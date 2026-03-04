"""
Prompt De-Dupe Node for ComfyUI-PromptDrafter
Takes a prompt string, identifies duplicate terms/phrases, resolves conflicts
(weights, formatting), and outputs a clean, de-duplicated string.
"""

import re
from enum import Enum, auto
from typing import List, Tuple, Optional, Dict


# ============================================================================
# Constants & Enums
# ============================================================================

class Category(Enum):
    TAG = auto()
    PROSE = auto()
    GROUPED_BRACKET = auto()
    WILDCARD = auto()


class WeightType(Enum):
    EXPLICIT = auto()
    IMPLICIT = auto()


class BracketStyle(Enum):
    NONE = auto()
    ROUND = auto()
    SQUARE = auto()


INDICATOR_WORDS = {
    # Articles
    "a", "an", "the",
    # Pronouns
    "she", "he", "her", "his", "they", "them", "it", "its",
    "i", "my", "we", "you", "your",
    # To-be verbs
    "is", "are", "was", "were", "am", "be", "been", "being",
    # Auxiliary/modal verbs
    "has", "have", "had", "does", "do", "did",
    "will", "would", "can", "could", "should",
    # Prepositions
    "in", "on", "at", "with", "from", "into",
    "along", "through", "across", "beside",
    "between", "during",
    # Conjunctions
    "and", "but", "or", "while", "because", "although",
}


# ============================================================================
# Segment Object
# ============================================================================

class SegmentObject:
    """Represents a single parsed segment of a prompt."""

    def __init__(self):
        self.index: int = 0
        self.raw_content: str = ""
        self.category: Category = Category.TAG
        self.clean_key: str = ""
        self.display_term: str = ""
        self.weight: float = 1.0
        self.weight_type: WeightType = WeightType.IMPLICIT
        self.bracket_style: BracketStyle = BracketStyle.NONE
        self.separator: Optional[str] = None
        self.consumed: bool = False
        self.duplicate: bool = False
        self.is_grouped_bracket: bool = False
        self.is_wildcard: bool = False
        self.sub_terms: Optional[List['SegmentObject']] = None
        self.source_group: Optional['SegmentObject'] = None
        self.protected: bool = False


# ============================================================================
# Helper Functions
# ============================================================================

def _remove_outer_brackets(text: str) -> str:
    """Strip outermost matching ( ) or [ ] from text."""
    stripped = text.strip()
    if (stripped.startswith("(") and stripped.endswith(")")) or \
       (stripped.startswith("[") and stripped.endswith("]")):
        return stripped[1:-1]
    return stripped


def _remove_weight_suffix(text: str) -> str:
    """Strip :FLOAT from the end of text (before optional closing bracket)."""
    return re.sub(r':\d+\.?\d*\s*$', '', text)


def _extract_weight(raw_content: str) -> Tuple[float, WeightType]:
    """Extract weight value and type from raw content."""
    match = re.search(r':(\d+\.?\d*)\s*[)\]]?\s*$', raw_content)
    if match:
        return (float(match.group(1)), WeightType.EXPLICIT)
    return (1.0, WeightType.IMPLICIT)


def _extract_bracket_style(raw_content: str) -> BracketStyle:
    """Determine bracket style of raw content."""
    stripped = raw_content.strip()
    if stripped.startswith("(") and stripped.endswith(")"):
        return BracketStyle.ROUND
    if stripped.startswith("[") and stripped.endswith("]"):
        return BracketStyle.SQUARE
    return BracketStyle.NONE


def _has_underscore(raw_content: str) -> bool:
    """Check if the term (without brackets/weight) contains underscores."""
    term = _remove_outer_brackets(raw_content)
    term = _remove_weight_suffix(term)
    return "_" in term


def _extract_display_term(raw_content: str) -> str:
    """Extract the display term (without brackets/weight)."""
    term = _remove_outer_brackets(raw_content)
    term = _remove_weight_suffix(term)
    return term.strip()


def _generate_clean_key(raw_content: str) -> str:
    """Generate a normalized comparison key."""
    text = _remove_outer_brackets(raw_content)
    text = _remove_weight_suffix(text)
    text = text.lower()
    text = text.replace("_", " ")
    text = text.strip()
    return text


def _is_scheduling_syntax(raw_content: str) -> bool:
    """Detect ComfyUI step-scheduling syntax like [blue eyes:green eyes:0.5]."""
    return bool(re.match(r'\[([^:\]]+):([^:\]]+):([\d.]+)\]', raw_content.strip()))


def _is_lora_syntax(raw_content: str) -> bool:
    """Detect LoRA reference syntax.

    Accepts all four variants:
      <lora:filename:weight>   <lora:filename>
      <filename:weight>        <filename>
    """
    return bool(re.match(r'<(?:lora:)?[^>:][^>]*>', raw_content.strip()))


def _extract_lora_name(raw_content: str) -> Optional[str]:
    """Extract the LoRA model name (without prefix or weight) from a LoRA tag.

    Handles all four variants:
      <lora:filename:weight>  ->  'filename'
      <lora:filename>         ->  'filename'
      <filename:weight>       ->  'filename'
      <filename>              ->  'filename'

    Returns the lowercased name string, or None if not a valid LoRA tag.
    """
    m = re.match(r'<(?:lora:)?([^:>]+)(?::[^>]*)?>', raw_content.strip())
    if m:
        return m.group(1).lower()
    return None


def _extract_lora_weight(raw_content: str) -> float:
    """Extract the weight from a LoRA tag, defaulting to 1.0.

    Handles all four variants — weight is always the last colon-separated
    numeric field inside the angle brackets.
    """
    m = re.search(r':(\d+\.?\d*)>', raw_content.strip())
    if m:
        return float(m.group(1))
    return 1.0


def _is_wildcard(segment_content: str) -> bool:
    """Check if segment contains wildcard syntax."""
    if "{" in segment_content and "}" in segment_content:
        return True
    if re.search(r'__\w+__', segment_content):
        return True
    return False


def _is_grouped_bracket(segment_content: str) -> bool:
    """Check if segment is a grouped bracket expression with commas.

    Handles both single-wrapped  (a, b, c:1.1)
    and double-wrapped           ((a, b, c:1.1))  /  ((a, b, c:1.1) )
    by peeling up to two layers of brackets before looking for commas
    at depth zero.
    """
    stripped = segment_content.strip()
    if not (stripped.startswith("(") and stripped.endswith(")")):
        return False
    inner = _extract_inner_content(stripped)
    if _contains_separator_at_depth_zero(inner, ","):
        return True
    # Second layer: handles ((a, b, c:weight)) or ((a, b, c:weight) )
    inner2 = inner.strip()
    if inner2.startswith("(") and inner2.endswith(")"):
        inner2 = _extract_inner_content(inner2)
        if _contains_separator_at_depth_zero(inner2, ","):
            return True
    return False


def _extract_inner_content(bracketed: str) -> str:
    """Extract content inside outermost brackets."""
    stripped = bracketed.strip()
    if (stripped.startswith("(") and stripped.endswith(")")) or \
       (stripped.startswith("[") and stripped.endswith("]")):
        return stripped[1:-1]
    return stripped


def _contains_separator_at_depth_zero(text: str, sep: str) -> bool:
    """Check if text contains the separator at bracket depth zero."""
    depth = 0
    for char in text:
        if char in "([{":
            depth += 1
        elif char in ")]}":
            depth = max(0, depth - 1)
        elif char == sep and depth == 0:
            return True
    return False


def _whole_word_pattern(phrase: str) -> str:
    """Build a whole-word regex pattern for a phrase."""
    escaped = re.escape(phrase)
    return r'(?<!\w)' + escaped + r'(?!\w)'


def _format_float(value: float) -> str:
    """Format a float for weight display."""
    if value == int(value):
        return f"{value:.1f}"
    # Remove trailing zeros but keep at least one decimal
    formatted = f"{value:.4f}".rstrip('0')
    if formatted.endswith('.'):
        formatted += '0'
    return formatted


def _format_tag(tag: 'SegmentObject', force_underscores: bool = False) -> str:
    """Format a tag segment for output."""
    term = tag.display_term

    # Apply force_underscores if enabled (TAG segments only)
    if force_underscores and tag.category == Category.TAG:
        term = term.replace(" ", "_")

    # Apply weight and brackets
    if tag.weight_type == WeightType.EXPLICIT and tag.weight != 1.0:
        return "(" + term + ":" + _format_float(tag.weight) + ")"
    elif tag.weight_type == WeightType.EXPLICIT and tag.weight == 1.0:
        return "(" + term + ":1.0)"
    elif tag.bracket_style == BracketStyle.ROUND:
        return "(" + term + ")"
    elif tag.bracket_style == BracketStyle.SQUARE:
        return "[" + term + "]"
    else:
        return term


# ============================================================================
# Core Pipeline
# ============================================================================

class DeDupeProcessor:
    """Implements the 8-phase de-duplication pipeline."""

    def __init__(
        self,
        force_underscores: bool = False,
        prose_threshold: int = 4,
        prefer_specified_weights: bool = True,
        remove_spaces_around_commas: bool = True,
    ):
        self.force_underscores = force_underscores
        self.prose_threshold = prose_threshold
        self.prefer_specified_weights = prefer_specified_weights
        self.remove_spaces_around_commas = remove_spaces_around_commas
        self.log_entries: List[str] = []
        self.duplicate_count: int = 0

    def _log(self, message: str):
        """Add a log entry."""
        self.log_entries.append(message)

    # ------------------------------------------------------------------
    # Phase 1: ZONE SPLIT
    # ------------------------------------------------------------------
    def phase1_zone_split(self, input_text: str) -> List[Tuple[str, Optional[str]]]:
        """Split input on BREAK / AND into independent zones.
        
        Returns list of (zone_text, separator_with_keyword_or_none) tuples.
        The separator includes the keyword AND any surrounding whitespace/commas
        exactly as they appeared in the original input, so rejoin is lossless.
        """
        # Capture the keyword together with any surrounding separators/whitespace
        # e.g. ", BREAK, " or " BREAK " or "\nBREAK\n"
        pattern = r'([,;\s]*\bBREAK\b[,;\s]*|[,;\s]*\bAND\b[,;\s]*)'
        parts = re.split(pattern, input_text)

        zones = []
        i = 0
        while i < len(parts):
            zone_text = parts[i].strip()
            separator = None
            if i + 1 < len(parts):
                separator = parts[i + 1]  # The full matched separator including keyword
                i += 2
            else:
                i += 1
            if zone_text or separator:
                zones.append((zone_text, separator))

        return zones

    # ------------------------------------------------------------------
    # Phase 2: TOKENIZE
    # ------------------------------------------------------------------
    def phase2_tokenize(self, zone_text: str) -> List[SegmentObject]:
        """Bracket-aware tokenization of a zone into segments."""
        segments = []
        current = ""
        depth = 0
        curly_depth = 0
        angle_depth = 0
        i = 0
        text = zone_text

        while i < len(text):
            char = text[i]

            # Track angle-bracket depth for <lora:...> and similar tags
            if char == "<" and depth == 0 and curly_depth == 0:
                angle_depth += 1
                current += char
                i += 1
                continue
            elif char == ">" and angle_depth > 0:
                angle_depth = max(0, angle_depth - 1)
                current += char
                i += 1
                # After closing a <...> tag at depth 0, if the next
                # non-space character is another <, split into a new segment.
                if angle_depth == 0 and depth == 0:
                    j = i
                    while j < len(text) and text[j] == " ":
                        j += 1
                    if j < len(text) and text[j] == "<":
                        content = current.strip()
                        if content:
                            seg = SegmentObject()
                            seg.raw_content = content
                            seg.separator = ""
                            segments.append(seg)
                        current = ""
                        i = j  # skip any spaces before the next tag
                continue

            # Inside an angle-bracket tag, accumulate without further parsing
            if angle_depth > 0:
                current += char
                i += 1
                continue

            # Track bracket depth
            if char in "([":
                depth += 1
                current += char
                i += 1
                continue
            elif char in ")]":
                depth = max(0, depth - 1)
                current += char
                i += 1
                # After closing a bracket, if depth is now 0 and the next
                # non-space character is an opening bracket, treat the
                # boundary as an implicit segment split (e.g. )(blue eyes:1.4)).
                if depth == 0:
                    j = i
                    while j < len(text) and text[j] == " ":
                        j += 1
                    if j < len(text) and text[j] in "([":
                        content = current.strip()
                        if content:
                            seg = SegmentObject()
                            seg.raw_content = content
                            seg.separator = ", "
                            segments.append(seg)
                        current = ""
                        i = j  # skip any spaces before the next bracket
                continue
            elif char == "{":
                curly_depth += 1
                depth += 1
                current += char
                i += 1
                continue
            elif char == "}":
                curly_depth = max(0, curly_depth - 1)
                depth = max(0, depth - 1)
                current += char
                i += 1
                continue

            # Only split at depth 0
            if depth == 0:
                # Check for comma+newline separator
                if char == "," and i + 1 < len(text) and text[i + 1] == "\n":
                    content = current.strip()
                    if content:
                        seg = SegmentObject()
                        seg.raw_content = content
                        seg.separator = ",\n"
                        segments.append(seg)
                    current = ""
                    i += 2
                    continue
                # Check for comma separator
                elif char == ",":
                    content = current.strip()
                    if content:
                        seg = SegmentObject()
                        seg.raw_content = content
                        # Capture trailing whitespace after comma
                        sep = ","
                        j = i + 1
                        while j < len(text) and text[j] == " ":
                            sep += " "
                            j += 1
                        seg.separator = sep if len(sep) > 1 else ", "
                        segments.append(seg)
                    current = ""
                    # Skip past comma and its trailing spaces
                    i += 1
                    while i < len(text) and text[i] == " ":
                        i += 1
                    continue
                # Check for semicolon separator
                elif char == ";":
                    content = current.strip()
                    if content:
                        seg = SegmentObject()
                        seg.raw_content = content
                        # Check for semicolon+newline
                        if i + 1 < len(text) and text[i + 1] == "\n":
                            seg.separator = ";\n"
                            i += 2
                        else:
                            seg.separator = ";"
                            i += 1
                        segments.append(seg)
                    else:
                        i += 1
                    current = ""
                    continue
                # Check for pipe separator (NOT inside curly braces)
                elif char == "|" and curly_depth == 0:
                    content = current.strip()
                    if content:
                        seg = SegmentObject()
                        seg.raw_content = content
                        seg.separator = "|"
                        segments.append(seg)
                    current = ""
                    i += 1
                    continue
                # Check for newline separator
                elif char == "\n":
                    content = current.strip()
                    # Consume all consecutive newlines to detect blank lines
                    j = i
                    while j < len(text) and text[j] == "\n":
                        j += 1
                    newline_sep = "\n\n" if (j - i) >= 2 else "\n"
                    if content:
                        seg = SegmentObject()
                        seg.raw_content = content
                        seg.separator = newline_sep
                        segments.append(seg)
                    current = ""
                    i = j
                    continue
                else:
                    current += char
                    i += 1
            else:
                current += char
                i += 1

        # Final segment
        content = current.strip()
        if content:
            seg = SegmentObject()
            seg.raw_content = content
            seg.separator = None
            segments.append(seg)

        # Assign indices
        for idx, seg in enumerate(segments):
            seg.index = idx

        return segments

    # ------------------------------------------------------------------
    # Phase 3: CATEGORIZE
    # ------------------------------------------------------------------
    def phase3_categorize(self, segments: List[SegmentObject]) -> None:
        """Label each segment as TAG, PROSE, GROUPED_BRACKET, or WILDCARD."""
        for seg in segments:
            # Check wildcard first
            if _is_wildcard(seg.raw_content):
                seg.category = Category.WILDCARD
                seg.is_wildcard = True
                continue

            # Check LoRA syntax — opaque
            if _is_lora_syntax(seg.raw_content):
                seg.category = Category.WILDCARD  # Treat as opaque
                seg.is_wildcard = True
                continue

            # Check scheduling syntax — opaque
            if _is_scheduling_syntax(seg.raw_content):
                seg.category = Category.WILDCARD  # Treat as opaque
                seg.is_wildcard = True
                continue

            # Check grouped bracket
            if _is_grouped_bracket(seg.raw_content):
                seg.category = Category.GROUPED_BRACKET
                seg.is_grouped_bracket = True
                continue

            # Prose vs Tag detection
            seg.category = self._classify_prose_or_tag(seg.raw_content)

    def _classify_prose_or_tag(self, content: str) -> Category:
        """Classify a segment as PROSE or TAG."""
        # Strip weights and brackets for analysis
        analysis_text = _remove_outer_brackets(content)
        analysis_text = _remove_weight_suffix(analysis_text)
        analysis_text = analysis_text.lower()
        words = analysis_text.split()

        # Primary check: indicator words (whole word match)
        for word in words:
            if word in INDICATOR_WORDS:
                return Category.PROSE

        # Fallback: word count
        if len(words) > self.prose_threshold:
            return Category.PROSE

        return Category.TAG

    # ------------------------------------------------------------------
    # Phase 4: NORMALIZE
    # ------------------------------------------------------------------
    def phase4_normalize(self, segments: List[SegmentObject]) -> None:
        """Build clean keys and extract metadata for each segment."""
        for seg in segments:
            if seg.is_wildcard:
                # Wildcards are frozen — minimal normalization
                seg.clean_key = seg.raw_content
                seg.display_term = seg.raw_content
                continue

            seg.clean_key = _generate_clean_key(seg.raw_content)
            seg.display_term = _extract_display_term(seg.raw_content)
            seg.weight, seg.weight_type = _extract_weight(seg.raw_content)
            seg.bracket_style = _extract_bracket_style(seg.raw_content)

            # Handle grouped brackets — parse sub-terms
            if seg.is_grouped_bracket:
                self._parse_group_sub_terms(seg)

            # Handle single-sub-term groups: treat as regular weighted tag
            if seg.is_grouped_bracket and seg.sub_terms and len(seg.sub_terms) == 1:
                # Convert to regular TAG
                sub = seg.sub_terms[0]
                seg.category = Category.TAG
                seg.is_grouped_bracket = False
                seg.clean_key = sub.clean_key
                seg.display_term = sub.display_term
                seg.sub_terms = None

    def _parse_group_sub_terms(self, segment: SegmentObject) -> None:
        """Parse sub-terms from a grouped bracket expression.

        Handles both single-wrapped  (a, b, c:1.1)
        and double-wrapped           ((a, b, c:1.1))  /  ((a, b, c:1.1) )
        by peeling bracket layers until the commas are at depth zero.
        """
        inner = _extract_inner_content(segment.raw_content)

        # If the inner content is itself a bracketed group (double-wrap),
        # peel that layer too so commas are at depth zero.
        inner_stripped = inner.strip()
        if inner_stripped.startswith("(") and inner_stripped.endswith(")"):
            inner = _extract_inner_content(inner_stripped)

        # The group weight is the :value at the end of the inner content
        group_weight, group_weight_type = _extract_weight("(" + inner + ")")

        # Remove the group weight from inner content for sub-term parsing
        inner_without_weight = _remove_weight_suffix(inner).strip()

        # Split on commas (internal commas)
        raw_sub_terms = inner_without_weight.split(",")

        sub_terms = []
        for raw in raw_sub_terms:
            raw = raw.strip()
            if not raw:
                continue
            sub = SegmentObject()
            sub.clean_key = _generate_clean_key(raw)
            sub.display_term = _extract_display_term(raw)
            sub.weight = group_weight
            sub.weight_type = group_weight_type
            sub.source_group = segment
            sub.protected = True
            sub_terms.append(sub)

        segment.sub_terms = sub_terms

    # ------------------------------------------------------------------
    # Phase 5: RESOLVE (De-duplication)
    # ------------------------------------------------------------------
    def phase5_resolve(self, segments: List[SegmentObject]) -> None:
        """De-duplicate tags and resolve weight/format conflicts."""
        self._resolve_lora_duplicates(segments)
        self._resolve_tag_duplicates(segments)
        self._resolve_group_conflicts(segments)
        self._resolve_prose_duplicates(segments)

    def _resolve_lora_duplicates(self, segments: List[SegmentObject]) -> None:
        """Deduplicate LoRA segments by name, keeping the one with the highest weight."""
        # Map lora_name -> index of the segment we are keeping
        seen: Dict[str, int] = {}

        for i, seg in enumerate(segments):
            if not _is_lora_syntax(seg.raw_content):
                continue
            if seg.duplicate or seg.consumed:
                continue

            lora_name = _extract_lora_name(seg.raw_content)
            if lora_name is None:
                continue

            if lora_name not in seen:
                seen[lora_name] = i
                continue

            # Duplicate LoRA found — compare weights
            master_idx = seen[lora_name]
            master = segments[master_idx]
            current_weight = _extract_lora_weight(seg.raw_content)
            master_weight = _extract_lora_weight(master.raw_content)

            if current_weight > master_weight:
                # Current segment has a higher weight — keep it, discard master
                master.duplicate = True
                self.duplicate_count += 1
                self._log(
                    f'Removed duplicate LoRA "{master.raw_content}" '
                    f'(weight {_format_float(master_weight)}) -- '
                    f'"{seg.raw_content}" (weight {_format_float(current_weight)}) kept'
                )
                seen[lora_name] = i
            else:
                # Master weight is >= current — discard current
                seg.duplicate = True
                self.duplicate_count += 1
                self._log(
                    f'Removed duplicate LoRA "{seg.raw_content}" '
                    f'(weight {_format_float(current_weight)}) -- '
                    f'"{master.raw_content}" (weight {_format_float(master_weight)}) kept'
                )

    def _resolve_tag_duplicates(self, segments: List[SegmentObject]) -> None:
        """Resolve TAG vs TAG duplicates."""
        seen: Dict[str, int] = {}

        for seg in segments:
            if seg.category != Category.TAG:
                continue
            if seg.is_wildcard or seg.consumed or seg.duplicate:
                continue

            key = seg.clean_key
            if not key:
                continue

            if key not in seen:
                seen[key] = seg.index
                continue

            # Duplicate found
            master = self._get_segment_by_index(segments, seen[key])
            if master is None:
                seen[key] = seg.index
                continue

            dupe = seg

            # Capture master state BEFORE the merge for accurate log comparison
            master_weight_before = master.weight
            master_type_before = master.weight_type

            # Weight resolution
            resolved_weight = self._resolve_weight(master, dupe)
            if dupe.weight_type == WeightType.EXPLICIT:
                master.weight_type = WeightType.EXPLICIT
            master.weight = resolved_weight

            # Bracket style: if dupe has explicit weight, master should get round brackets
            if dupe.weight_type == WeightType.EXPLICIT and master.bracket_style == BracketStyle.NONE:
                master.bracket_style = BracketStyle.ROUND

            # Underscore preference
            if _has_underscore(dupe.raw_content):
                master.display_term = _extract_display_term(dupe.raw_content)

            # Mark duplicate for removal
            dupe.duplicate = True
            self.duplicate_count += 1

            # Log: if master's weight/type actually changed, say "Merged"; otherwise "Removed duplicate"
            weight_changed = (master.weight != master_weight_before or master.weight_type != master_type_before)
            if weight_changed:
                self._log(
                    f'Merged: "{dupe.clean_key}" '
                    f'({dupe.weight_type.name.lower()} {_format_float(dupe.weight)}) -> '
                    f'"{master.display_term}" '
                    f'({master.weight_type.name.lower()} {_format_float(master.weight)}) '
                    f'at position {master.index}'
                )
            else:
                self._log(
                    f'Removed duplicate: "{dupe.clean_key}" '
                    f'({dupe.weight_type.name.lower()} {_format_float(dupe.weight)}) '
                    f'at position {master.index}'
                )

    def _resolve_group_conflicts(self, segments: List[SegmentObject]) -> None:
        """Resolve TAG vs GROUPED_BRACKET conflicts."""
        # Collect all surviving TAG segments
        active_tags = {}
        for s in segments:
            if s.category == Category.TAG and not s.duplicate and not s.consumed:
                active_tags[s.clean_key] = s

        for seg in segments:
            if seg.category != Category.GROUPED_BRACKET:
                continue
            if seg.duplicate or seg.consumed:
                continue
            if not seg.sub_terms:
                continue

            for sub_term in seg.sub_terms:
                if sub_term.clean_key in active_tags:
                    standalone = active_tags[sub_term.clean_key]

                    # Determine if de-grouping is needed
                    needs_degroup = (
                        standalone.weight_type == WeightType.EXPLICIT
                        and sub_term.weight_type == WeightType.EXPLICIT
                        and standalone.weight > sub_term.weight
                    )

                    if needs_degroup:
                        self._degroup(seg, sub_term, standalone, segments)
                        # Refresh active_tags after degroup
                        active_tags = {}
                        for s in segments:
                            if s.category == Category.TAG and not s.duplicate and not s.consumed:
                                active_tags[s.clean_key] = s
                        break  # Re-check from scratch after structural change
                    else:
                        # Group wins, standalone removed
                        standalone.duplicate = True
                        self.duplicate_count += 1
                        self._log(
                            f'Removed standalone "{standalone.display_term}" '
                            f'({standalone.weight_type.name.lower()} {_format_float(standalone.weight)}) -- '
                            f'group "{seg.raw_content}" takes precedence'
                        )
                        # Remove from active_tags
                        if standalone.clean_key in active_tags:
                            del active_tags[standalone.clean_key]

    def _degroup(
        self,
        group_segment: SegmentObject,
        conflicting_sub_term: SegmentObject,
        standalone: SegmentObject,
        segments: List[SegmentObject],
    ) -> None:
        """Break a grouped bracket expression apart due to weight conflict."""
        # Mark the original group for removal
        group_segment.duplicate = True

        # Create new standalone segments for each sub-term
        new_segments = []
        for sub in group_segment.sub_terms:
            new_seg = SegmentObject()
            new_seg.category = Category.TAG
            new_seg.separator = ", "
            new_seg.bracket_style = BracketStyle.ROUND

            if sub.clean_key == conflicting_sub_term.clean_key:
                # Conflicting sub-term — use standalone's higher weight
                new_seg.weight = standalone.weight
                new_seg.weight_type = WeightType.EXPLICIT
                new_seg.display_term = sub.display_term
                # Apply underscore preference
                if _has_underscore(standalone.raw_content) or _has_underscore(sub.display_term):
                    new_seg.display_term = sub.display_term.replace(" ", "_") if "_" in sub.display_term else sub.display_term
                new_seg.clean_key = sub.clean_key
            else:
                # Non-conflicting sub-term — gets the group's original weight
                new_seg.weight = sub.weight
                new_seg.weight_type = sub.weight_type
                new_seg.display_term = sub.display_term
                new_seg.clean_key = sub.clean_key

            new_segments.append(new_seg)

        # Last new segment inherits the group's original separator
        if new_segments:
            new_segments[-1].separator = group_segment.separator

        # Insert new segments at the group's original position
        insert_idx = None
        for i, s in enumerate(segments):
            if s is group_segment:
                insert_idx = i
                break

        if insert_idx is not None:
            for j, ns in enumerate(new_segments):
                segments.insert(insert_idx + 1 + j, ns)

        # Mark the standalone as consumed
        standalone.duplicate = True
        self.duplicate_count += 1

        # Re-index
        for idx, s in enumerate(segments):
            s.index = idx

        # Build log
        new_parts = []
        for ns in new_segments:
            new_parts.append(_format_tag(ns, self.force_underscores))
        self._log(
            f'De-grouped "{group_segment.raw_content}" to resolve\n'
            f'  weight conflict with standalone "({standalone.display_term}:{_format_float(standalone.weight)})".\n'
            f'  -> {", ".join(new_parts)}'
        )

    def _resolve_prose_duplicates(self, segments: List[SegmentObject]) -> None:
        """Remove exact duplicate prose segments."""
        seen_prose: Dict[str, int] = {}
        for seg in segments:
            if seg.category != Category.PROSE:
                continue
            if seg.duplicate or seg.consumed:
                continue
            key = seg.clean_key
            if key in seen_prose:
                seg.duplicate = True
                self.duplicate_count += 1
                self._log(f'Removed duplicate prose segment: "{seg.raw_content}"')
            else:
                seen_prose[key] = seg.index

    def _resolve_weight(self, master: SegmentObject, dupe: SegmentObject) -> float:
        """Resolve weight conflict between master and duplicate."""
        if self.prefer_specified_weights:
            if master.weight_type == WeightType.EXPLICIT and dupe.weight_type == WeightType.EXPLICIT:
                return max(master.weight, dupe.weight)
            elif dupe.weight_type == WeightType.EXPLICIT:
                return dupe.weight
            elif master.weight_type == WeightType.EXPLICIT:
                return master.weight
            else:
                return 1.0
        else:
            return max(master.weight, dupe.weight)

    def _get_segment_by_index(self, segments: List[SegmentObject], index: int) -> Optional[SegmentObject]:
        """Find a segment by its index."""
        for s in segments:
            if s.index == index and not s.duplicate and not s.consumed:
                return s
        return None

    # ------------------------------------------------------------------
    # Phase 6: SCAN PROSE (Tag Injection)
    # ------------------------------------------------------------------
    def phase6_scan_prose(self, segments: List[SegmentObject]) -> None:
        """Find tag phrases inside prose segments and inject formatted versions."""
        # Collect all surviving TAG segments
        active_tags = [
            s for s in segments
            if s.category == Category.TAG and not s.duplicate and not s.consumed
        ]

        for prose_seg in segments:
            if prose_seg.category != Category.PROSE:
                continue
            if prose_seg.is_wildcard:
                continue
            # Skip segments whose raw content is a bracketed weighted
            # expression — e.g. "(nervous expression:1.2)".  These can be
            # misclassified as PROSE when prose_threshold is low, but
            # injecting formatted tags into their text would corrupt them.
            if re.match(r'^[\(\[].*:\d+\.?\d*[\)\]]\s*$', prose_seg.raw_content.strip()):
                continue

            prose_text = prose_seg.raw_content

            for tag in active_tags:
                if tag.consumed or tag.duplicate:
                    continue

                # Build whole-word regex for the clean key
                pattern = _whole_word_pattern(tag.clean_key)
                underscore_variant = tag.clean_key.replace(" ", "_")
                pattern_us = _whole_word_pattern(underscore_variant)

                matched_pattern = None
                if re.search(pattern, prose_text, re.IGNORECASE):
                    matched_pattern = pattern
                elif underscore_variant != tag.clean_key and re.search(pattern_us, prose_text, re.IGNORECASE):
                    matched_pattern = pattern_us

                if matched_pattern:
                    # Build formatted replacement
                    replacement = _format_tag(tag, self.force_underscores)

                    # Replace the FIRST match in the prose
                    prose_text = re.sub(matched_pattern, replacement, prose_text, count=1, flags=re.IGNORECASE)

                    # Mark standalone tag as consumed
                    tag.consumed = True
                    self.duplicate_count += 1

                    self._log(
                        f'Consumed tag "{tag.display_term}" into prose segment at position {prose_seg.index}'
                    )

            # Update the prose segment's content
            prose_seg.raw_content = prose_text

    # ------------------------------------------------------------------
    # Phase 7: RECONSTRUCT
    # ------------------------------------------------------------------

    @staticmethod
    def _separator_rank(sep: Optional[str]) -> int:
        """Return a rank for separator 'weight' so we can promote the largest.

        Higher rank = more whitespace / more intentional separation.
          \n\n  (blank line)  -> 3
          \n    (newline)     -> 2
          ,\n   (comma+nl)   -> 1   (treated as a regular comma boundary)
          ,     (comma)      -> 1
          None / other       -> 0
        """
        if sep is None:
            return 0
        if "\n\n" in sep:
            return 3
        if "\n" in sep:
            return 2
        if sep.startswith(",") or sep.startswith(";") or sep.startswith("|"):
            return 1
        return 0

    def phase7_reconstruct(self, segments: List[SegmentObject]) -> str:
        """Rebuild the output string from surviving segments.

        When duplicate/consumed segments are skipped, their separators are
        not simply discarded.  Instead the strongest separator seen in any
        run of skipped segments is promoted:

        * Separators that *trail* a surviving segment (i.e. skipped segments
          that come immediately after it) are promoted onto that surviving
          segment's own separator, so blank lines are not lost when the
          segment that originally carried the \\n\\n is removed.

        * Separators that *precede* the first surviving segment are discarded
          (nothing to attach them to).
        """
        output_parts = []
        # Strongest separator accumulated from skipped segments since the
        # last surviving segment was emitted.
        pending_sep: Optional[str] = None

        for seg in segments:
            if seg.consumed or seg.duplicate:
                # Accumulate the strongest separator from this skipped segment
                if self._separator_rank(seg.separator) > self._separator_rank(pending_sep):
                    pending_sep = seg.separator
                continue

            if seg.is_wildcard:
                formatted = seg.raw_content
            elif seg.category == Category.TAG:
                formatted = _format_tag(seg, self.force_underscores)
            elif seg.category == Category.GROUPED_BRACKET:
                formatted = seg.raw_content
            elif seg.category == Category.PROSE:
                formatted = seg.raw_content
            else:
                formatted = seg.raw_content

            # If there were skipped segments before this one, their pending
            # separator belongs to the *previous* surviving segment's trailing
            # separator — patch it now before appending the new part.
            if pending_sep is not None and output_parts:
                prev = output_parts[-1]
                if self._separator_rank(pending_sep) > self._separator_rank(prev["separator"]):
                    prev["separator"] = pending_sep
            pending_sep = None  # reset for the next run of skipped segments

            output_parts.append({
                "text": formatted,
                "separator": seg.separator,
            })

        # If there are still skipped segments after the last surviving one,
        # promote their separator onto the last part (edge case).
        if pending_sep is not None and output_parts:
            prev = output_parts[-1]
            if self._separator_rank(pending_sep) > self._separator_rank(prev["separator"]):
                prev["separator"] = pending_sep

        # Build the string
        result = ""
        for i, part in enumerate(output_parts):
            result += part["text"]
            if part["separator"] and i < len(output_parts) - 1:
                result += part["separator"]

        return result

    # ------------------------------------------------------------------
    # Phase 8: CLEANUP
    # ------------------------------------------------------------------
    def phase8_cleanup(self, text: str) -> str:
        """Fix separator artifacts, spacing issues, and trailing characters."""
        # [^\S\n] matches whitespace that is NOT a newline, so we can
        # collapse/trim spaces without destroying intentional newlines.

        # 1. Remove trailing separators at the end (preserve newlines in body)
        text = re.sub(r'[^\S\n]*[,;|][^\S\n]*$', '', text)
        text = text.rstrip('\n')

        # 2. Remove leading separators at the start (preserve newlines in body)
        text = re.sub(r'^[^\S\n]*[,;|][^\S\n]*', '', text)
        text = text.lstrip('\n')

        # 3. Collapse doubled separators (don't let \s* swallow newlines)
        text = re.sub(r',[^\S\n]*,', ',', text)
        text = re.sub(r';[^\S\n]*;', ';', text)
        text = re.sub(r'\|[^\S\n]*\|', '|', text)

        # 4. Fix extra spaces BEFORE separators (but not newlines before them)
        text = re.sub(r'[^\S\n]+,', ',', text)
        text = re.sub(r'[^\S\n]+;', ';', text)
        text = re.sub(r'[^\S\n]+\|', '|', text)

        # 5. Normalize spaces AFTER commas/semicolons (if toggle is on).
        #    Only normalise inline whitespace — stop at a newline so that
        #    ",\n" separators are left intact.
        if self.remove_spaces_around_commas:
            text = re.sub(r',[^\S\n]*(?!\n)', ', ', text)
            text = re.sub(r';[^\S\n]*(?!\n)', '; ', text)

        # 6. Collapse multiple consecutive inline spaces (not newlines)
        text = re.sub(r'[^\S\n]{2,}', ' ', text)

        # 6b. Collapse runs of 3+ newlines to at most 2 (one blank line),
        #     but never collapse \n\n -> \n.
        text = re.sub(r'\n{3,}', '\n\n', text)

        # 7. Final trim (strip only inline whitespace from each end, keep
        #    internal newlines intact)
        text = text.strip()

        return text

    # ------------------------------------------------------------------
    # Main Process
    # ------------------------------------------------------------------
    def process(self, input_string: str) -> Tuple[str, str, int]:
        """
        Run the full de-duplication pipeline.

        Returns:
            (cleaned_string, removed_items_log, duplicate_count)
        """
        self.log_entries = []
        self.duplicate_count = 0

        # Handle empty input
        if not input_string or not input_string.strip():
            return ("", "", 0)

        # Phase 1: Zone Split
        zones = self.phase1_zone_split(input_string)

        zone_results = []
        zone_keywords = []

        for zone_text, keyword in zones:
            if not zone_text:
                zone_results.append("")
                if keyword:
                    zone_keywords.append(keyword)
                continue

            # Phase 2: Tokenize
            segments = self.phase2_tokenize(zone_text)

            if not segments:
                zone_results.append("")
                if keyword:
                    zone_keywords.append(keyword)
                continue

            # Phase 3: Categorize
            self.phase3_categorize(segments)

            # Phase 4: Normalize
            self.phase4_normalize(segments)

            # Phase 5: Resolve
            self.phase5_resolve(segments)

            # Phase 6: Scan Prose
            self.phase6_scan_prose(segments)

            # Phase 7: Reconstruct
            zone_result = self.phase7_reconstruct(segments)
            zone_results.append(zone_result)

            if keyword:
                zone_keywords.append(keyword)

        # Rejoin zones using the original separators (which include the keyword
        # and surrounding whitespace/commas exactly as they appeared in the input)
        final_output = zone_results[0] if zone_results else ""
        for i in range(1, len(zone_results)):
            kw_idx = i - 1
            if kw_idx < len(zone_keywords) and zone_keywords[kw_idx]:
                final_output += zone_keywords[kw_idx] + zone_results[i]
            else:
                final_output += zone_results[i]

        # Phase 8: Cleanup
        final_output = self.phase8_cleanup(final_output)

        # Build log
        if self.log_entries:
            self._log(f'Total duplicates resolved: {self.duplicate_count}')

        removed_items = "\n".join(
            f"[PromptDrafter De-Dupe] {entry}" for entry in self.log_entries
        )

        return (final_output, removed_items, self.duplicate_count)


# ============================================================================
# ComfyUI Node
# ============================================================================

class DeDupe_PromptDrafter:
    """
    A node for de-duplicating prompt strings.

    Takes a prompt string as input, identifies duplicate terms/phrases,
    resolves conflicts (weights, formatting), and outputs a clean,
    de-duplicated string.
    """

    CATEGORY = "PromptDrafter"
    DISPLAY_NAME = "Prompt De-Dupe - PromptDrafter"
    FUNCTION = "process"
    RETURN_TYPES = ("STRING", "STRING", "INT")
    RETURN_NAMES = ("cleaned_string", "removed_items", "duplicate_count")
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "input_string": ("STRING", {
                    "forceInput": True,
                }),
                "prose_threshold": ("INT", {
                    "default": 4,
                    "min": 1,
                    "max": 20,
                    "step": 1,
                    "display": "number"
                }),
            },
            "optional": {
                "force_underscores": ("BOOLEAN", {
                    "default": False,
                }),
                "prefer_specified_weights": ("BOOLEAN", {
                    "default": True,
                }),
                "remove_spaces_around_commas": ("BOOLEAN", {
                    "default": True,
                }),
            },
            "hidden": {
                "unique_id": "UNIQUE_ID"
            }
        }

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        """Force re-execution when inputs change."""
        return float("nan")

    def process(
        self,
        input_string: str,
        force_underscores: bool = False,
        prose_threshold: int = 4,
        prefer_specified_weights: bool = True,
        remove_spaces_around_commas: bool = True,
        unique_id: str = "",
    ):
        # Guard against bad values (empty string, None, NaN) for prose_threshold
        try:
            prose_threshold = int(prose_threshold)
            if prose_threshold < 1:
                prose_threshold = 4
        except (ValueError, TypeError):
            prose_threshold = 4
        """
        Process the prompt through the de-duplication pipeline.

        Args:
            input_string: The raw prompt to de-duplicate
            force_underscores: Replace spaces with _ in TAG segments
            prose_threshold: Word count above which a segment is classified as PROSE
            prefer_specified_weights: Explicit weight beats implicit 1.0
            remove_spaces_around_commas: Normalize comma/semicolon spacing
            unique_id: Unique node ID

        Returns:
            Tuple of (cleaned_string, removed_items, duplicate_count)
        """
        processor = DeDupeProcessor(
            force_underscores=force_underscores,
            prose_threshold=prose_threshold,
            prefer_specified_weights=prefer_specified_weights,
            remove_spaces_around_commas=remove_spaces_around_commas,
        )

        cleaned_string, removed_items, duplicate_count = processor.process(input_string)

        # Print log to console
        if removed_items:
            print(removed_items)

        return {"ui": {"text": [cleaned_string]}, "result": (cleaned_string, removed_items, duplicate_count)}
