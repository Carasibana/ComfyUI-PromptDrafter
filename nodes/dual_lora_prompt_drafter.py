"""
Dual Prompt Drafter + Loaded Loras Node for ComfyUI-PromptDrafter
Dual positive/negative prompt fields plus a lora_string field with
bi-directional LoRA state sync support.
"""

import os
import re

try:
    import folder_paths as _folder_paths
except ImportError:
    _folder_paths = None

from ..utils.file_manager import FileManager
from ..utils.wildcard_parser import WildcardParser
from ..utils.text_processor import TextProcessor


class DualLora_PromptDrafter:
    """
    A node for drafting both positive and negative prompts with wildcard support,
    plus a single-line field to record the currently loaded LoRAs.

    Features:
    - Dual text fields for positive (green) and negative (red) prompts
    - Single-line 'loaded_loras' text field
    - Optional prefix and suffix inputs for both prompts
    - Dynamic wildcard ports based on {wildcard_name} patterns in text
    - Save/Load functionality stored in the dual_lora_prompts subfolder
    """

    CATEGORY = "PromptDrafter"
    DISPLAY_NAME = "Dual Prompts - PromptDrafter + Loaded Loras"
    FUNCTION = "process"
    RETURN_TYPES = ("STRING", "STRING", "STRING", "LORA_STACK", "STRING", "STRING")
    RETURN_NAMES = ("positive_prompt", "negative_prompt", "loaded_loras", "lora_stack", "positive_raw", "negative_raw")
    OUTPUT_NODE = True

    # Class variable to track sequential wildcard indices (memory-based, resets on restart)
    _wildcard_indices = {}

    @classmethod
    def INPUT_TYPES(cls):
        # Get list of saved prompts for the dropdown
        saved_prompts = FileManager.list_dual_lora_prompts()
        saved_prompts_list = [""] + saved_prompts if saved_prompts else [""]

        return {
            "required": {
                "positive_prompt": ("STRING", {
                    "multiline": True,
                    "default": "",
                    "placeholder": "Enter positive prompt...\nUse {wildcard_name} for wildcards"
                }),
                "negative_prompt": ("STRING", {
                    "multiline": True,
                    "default": "",
                    "placeholder": "Enter negative prompt...\nUse {wildcard_name} for wildcards"
                }),
                "lora_string": ("STRING", {
                    "multiline": True,
                    "default": "",
                    "placeholder": "e.g. <lora:name:0.8> <lora:name2:1.0>",
                    "dynamicPrompts": False
                }),
                "push_lora_on_load": ("BOOLEAN", {
                    "default": False,
                    "label_on": "Push LoRA list to connected LoRA Manager on Load: ON",
                    "label_off": "Push LoRA list to connected LoRA Manager on Load: OFF"
                }),
            },
            "optional": {
                "positive_prefix": ("STRING", {
                    "forceInput": True,
                    "default": ""
                }),
                "positive_suffix": ("STRING", {
                    "forceInput": True,
                    "default": ""
                }),
                "negative_prefix": ("STRING", {
                    "forceInput": True,
                    "default": ""
                }),
                "negative_suffix": ("STRING", {
                    "forceInput": True,
                    "default": ""
                }),
                "prompt_name": ("STRING", {
                    "default": "",
                    "placeholder": "Name for saving/loading"
                }),
                "load_prompt": (saved_prompts_list, {
                    "default": ""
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
        positive_prompt: str,
        negative_prompt: str,
        lora_string: str = "",
        push_lora_on_load: bool = False,
        positive_prefix: str = "",
        positive_suffix: str = "",
        negative_prefix: str = "",
        negative_suffix: str = "",
        prompt_name: str = "",
        load_prompt: str = "",
        unique_id: str = "",
        **kwargs  # Catch dynamic wildcard inputs
    ):
        """
        Process the prompts with prefix/suffix and wildcard replacement.
        Save/load is handled entirely by the JS frontend via the API.

        Args:
            positive_prompt: The positive prompt text
            negative_prompt: The negative prompt text
            lora_string: LoRA string in <lora:name:strength> format (widget or wired)
            push_lora_on_load: When True, JS will also push lora_string to connected LoRA Manager
            positive_prefix: Optional prefix for positive prompt
            positive_suffix: Optional suffix for positive prompt
            negative_prefix: Optional prefix for negative prompt
            negative_suffix: Optional suffix for negative prompt
            prompt_name: Name for saving the prompt combination
            load_prompt: Name of prompt to load (handled by frontend)
            unique_id: Unique node ID for tracking
            **kwargs: Dynamic wildcard inputs (wildcard_name -> value)

        Returns:
            Tuple of (processed_positive, processed_negative, lora_string, lora_stack)
        """
        # --- WILDCARD PROCESSING ---
        wildcard_values = {}
        for key, value in kwargs.items():
            if key.startswith("wildcard_"):
                wildcard_values[key] = value

        # Process positive prompt
        processed_positive = TextProcessor.process_prompt(
            text=positive_prompt,
            prefix=positive_prefix,
            suffix=positive_suffix,
            wildcard_values=wildcard_values
        )

        # Process negative prompt
        processed_negative = TextProcessor.process_prompt(
            text=negative_prompt,
            prefix=negative_prefix,
            suffix=negative_suffix,
            wildcard_values=wildcard_values
        )

        # Clean up the prompts
        processed_positive = TextProcessor.clean_prompt(processed_positive)
        processed_negative = TextProcessor.clean_prompt(processed_negative)

        # --- RAW OUTPUTS (with wildcard substitution but no prefix/suffix) ---
        raw_positive = TextProcessor.process_prompt(
            text=positive_prompt,
            prefix="",
            suffix="",
            wildcard_values=wildcard_values
        )
        raw_positive = TextProcessor.clean_prompt(raw_positive)

        raw_negative = TextProcessor.process_prompt(
            text=negative_prompt,
            prefix="",
            suffix="",
            wildcard_values=wildcard_values
        )
        raw_negative = TextProcessor.clean_prompt(raw_negative)

        # --- OUTPUTS ---
        lora_stack = self._parse_lora_string_to_stack(lora_string)

        # Return ui dict so the JS onExecuted handler receives the live lora_string
        # value (which may differ from the widget if wired from an upstream LoRA Manager).
        return {
            "ui": {"lora_string": [lora_string]},
            "result": (processed_positive, processed_negative, lora_string, lora_stack, raw_positive, raw_negative)
        }

    def _resolve_lora_path(self, bare_name: str) -> str:
        """
        Given a bare LoRA name (no extension, no subfolder), search ComfyUI's
        registered lora folders and return the relative path entry that
        get_filename_list("loras") would return, e.g.:
            "Illustrious\\character\\ranma-....safetensors"
        Falls back to the bare_name unchanged if folder_paths is unavailable
        or no match is found.
        """
        if _folder_paths is None:
            return bare_name

        try:
            lora_list = _folder_paths.get_filename_list("loras")
        except Exception:
            return bare_name

        bare_lower = bare_name.lower()
        for entry in lora_list:
            stem = os.path.splitext(os.path.basename(entry))[0]
            if stem.lower() == bare_lower:
                return entry

        # No exact match — warn and return the original name so the stack
        # is still populated (downstream nodes may handle it gracefully).
        print(f"[PromptDrafter] WARNING: Could not find LoRA '{bare_name}' "
              f"in ComfyUI lora folders. Using bare name as fallback.")
        return bare_name

    def _parse_lora_string_to_stack(self, lora_string: str) -> list:
        """
        Converts a <lora:name:strength> formatted string into a LORA_STACK.
        Format: [(full_relative_path, model_strength, clip_strength), ...]
        The name is resolved to its full relative path (including subfolder and
        extension) by searching ComfyUI's registered lora folders.
        Single strength value is applied to both model and clip strength.
        Returns [] for empty or invalid input.
        """
        if not lora_string or not lora_string.strip():
            return []

        pattern = r"<lora:([^:>]+):([^>]+)>"
        matches = re.findall(pattern, lora_string)

        stack = []
        for name, strength_str in matches:
            try:
                strength = float(strength_str)
            except ValueError:
                print(f"[PromptDrafter] WARNING: Could not parse strength "
                      f"'{strength_str}' for lora '{name}'. Defaulting to 1.0.")
                strength = 1.0
            resolved_name = self._resolve_lora_path(name)
            stack.append((resolved_name, strength, strength))

        return stack

    @classmethod
    def get_wildcards_from_text(cls, positive_text: str, negative_text: str) -> list:
        """
        Get list of wildcard names from both prompt texts.
        Used by frontend to create dynamic ports.

        Args:
            positive_text: Positive prompt text
            negative_text: Negative prompt text

        Returns:
            List of unique wildcard names
        """
        return TextProcessor.get_combined_wildcards(positive_text, negative_text)


# API endpoints for frontend communication
class DualLora_PromptDrafterAPI:
    """API methods for frontend save/load operations."""

    @staticmethod
    def save_prompt(name: str, positive: str, negative: str, loaded_loras: str) -> dict:
        """Save a dual-lora prompt combination."""
        success = FileManager.save_dual_lora_prompt(name, positive, negative, loaded_loras)
        return {
            "success": success,
            "message": f"Saved prompt '{name}'" if success else f"Failed to save prompt '{name}'"
        }

    @staticmethod
    def load_prompt(name: str) -> dict:
        """Load a dual-lora prompt combination."""
        data = FileManager.load_dual_lora_prompt(name)
        if data:
            return {
                "success": True,
                "data": data
            }
        return {
            "success": False,
            "message": f"Failed to load prompt '{name}'"
        }

    @staticmethod
    def list_prompts() -> dict:
        """Get list of all saved dual-lora prompts."""
        prompts = FileManager.list_dual_lora_prompts()
        return {
            "success": True,
            "prompts": prompts
        }

    @staticmethod
    def delete_prompt(name: str) -> dict:
        """Delete a saved dual-lora prompt."""
        success = FileManager.delete_dual_lora_prompt(name)
        return {
            "success": success,
            "message": f"Deleted prompt '{name}'" if success else f"Failed to delete prompt '{name}'"
        }
