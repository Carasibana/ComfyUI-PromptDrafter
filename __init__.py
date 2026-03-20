"""
ComfyUI-PromptDrafter
A custom node pack for drafting and managing prompts with wildcard support.

Nodes:
- Dual Prompt Drafter: Main node with positive/negative prompt fields
- Dual Prompts + Loaded Loras: Extended dual prompt node with LoRA management and LoRA Manager integration
- Single Prompt Drafter: Single prompt field for flexible use
- Wildcard: Create and manage wildcard value lists
- Prompt Combiner: Combine multiple strings with smart comma handling
- Prompt De-Dupe: Intelligent de-duplication with weight conflict resolution
"""

import os
import json
from aiohttp import web
from server import PromptServer

from .nodes.dual_prompt_drafter import Dual_PromptDrafter, Dual_PromptDrafterAPI
from .nodes.dual_lora_prompt_drafter import DualLora_PromptDrafter, DualLora_PromptDrafterAPI
from .nodes.single_prompt_drafter import Single_PromptDrafter, Single_PromptDrafterAPI
from .nodes.wildcard_node import Wildcard_PromptDrafter, Wildcard_PromptDrafterAPI
from .nodes.prompt_combiner import Combiner_PromptDrafter
from .nodes.prompt_dedupe import DeDupe_PromptDrafter
from .utils.file_manager import FileManager
from .utils.wildcard_parser import WildcardParser

# Extension directory
EXTENSION_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIRECTORY = os.path.join(EXTENSION_DIR, "js")

# ============================================================================
# Legacy compatibility shims — subclass each node with DEPRECATED = True so
# ComfyUI resolves old workflow keys but hides them from the Add Node menu.
# DO NOT REMOVE these classes — they are required for backward compatibility.
# ============================================================================

class _Compat_DualPromptDrafter(Dual_PromptDrafter):
    DEPRECATED = True

class _Compat_DualLoraPromptDrafter(DualLora_PromptDrafter):
    DEPRECATED = True

class _Compat_SinglePromptDrafter(Single_PromptDrafter):
    DEPRECATED = True

class _Compat_Wildcard(Wildcard_PromptDrafter):
    DEPRECATED = True

class _Compat_PromptCombiner(Combiner_PromptDrafter):
    DEPRECATED = True

class _Compat_PromptDeDupe(DeDupe_PromptDrafter):
    DEPRECATED = True

# Node class mappings for ComfyUI
NODE_CLASS_MAPPINGS = {
    # New standardized IDs — visible in the Add Node menu
    "Dual_PromptDrafter": Dual_PromptDrafter,
    "DualLora_PromptDrafter": DualLora_PromptDrafter,
    "Single_PromptDrafter": Single_PromptDrafter,
    "Wildcard_PromptDrafter": Wildcard_PromptDrafter,
    "Combiner_PromptDrafter": Combiner_PromptDrafter,
    "DeDupe_PromptDrafter": DeDupe_PromptDrafter,

    # Legacy aliases — DEPRECATED shims, hidden from menu, load old workflows
    "DualPromptDrafter": _Compat_DualPromptDrafter,
    "DualLoraPromptDrafter": _Compat_DualLoraPromptDrafter,
    "SinglePromptDrafter": _Compat_SinglePromptDrafter,
    "Wildcard": _Compat_Wildcard,
    "PromptCombiner": _Compat_PromptCombiner,
    "PromptDeDupe": _Compat_PromptDeDupe,
}

# Display names for nodes in the UI
NODE_DISPLAY_NAME_MAPPINGS = {
    "Dual_PromptDrafter": Dual_PromptDrafter.DISPLAY_NAME,
    "DualLora_PromptDrafter": DualLora_PromptDrafter.DISPLAY_NAME,
    "Single_PromptDrafter": Single_PromptDrafter.DISPLAY_NAME,
    "Wildcard_PromptDrafter": Wildcard_PromptDrafter.DISPLAY_NAME,
    "Combiner_PromptDrafter": Combiner_PromptDrafter.DISPLAY_NAME,
    "DeDupe_PromptDrafter": DeDupe_PromptDrafter.DISPLAY_NAME,
}

# Tell ComfyUI where to find the web files
WEB_DIRECTORY = "./js"

# Version info
__version__ = "1.3.5"


# ============================================================================
# API Routes for frontend communication
# ============================================================================

@PromptServer.instance.routes.post("/promptdrafter/dual/save")
async def save_dual_prompt(request):
    """Save a dual prompt combination."""
    try:
        data = await request.json()
        name = data.get("name", "").strip()
        positive = data.get("positive", "")
        negative = data.get("negative", "")
        force = data.get("force", False)

        if not name:
            return web.json_response({"success": False, "message": "Name is required"})

        if not force and FileManager.prompt_exists("dual_prompts", name):
            return web.json_response({"success": False, "already_exists": True,
                                      "message": f"A prompt named '{name}' already exists"})

        result = Dual_PromptDrafterAPI.save_prompt(name, positive, negative)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.get("/promptdrafter/dual/load/{name}")
async def load_dual_prompt(request):
    """Load a dual prompt combination."""
    try:
        name = request.match_info.get("name", "")
        if not name:
            return web.json_response({"success": False, "message": "Name is required"})
        
        result = Dual_PromptDrafterAPI.load_prompt(name)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.get("/promptdrafter/dual/list")
async def list_dual_prompts(request):
    """Get list of all saved dual prompts."""
    try:
        result = Dual_PromptDrafterAPI.list_prompts()
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.delete("/promptdrafter/dual/delete/{name}")
async def delete_dual_prompt(request):
    """Delete a saved dual prompt."""
    try:
        name = request.match_info.get("name", "")
        if not name:
            return web.json_response({"success": False, "message": "Name is required"})
        
        result = Dual_PromptDrafterAPI.delete_prompt(name)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


# ============================================================================
# API Routes: Dual Lora Prompt Drafter
# ============================================================================

@PromptServer.instance.routes.post("/promptdrafter/dual_lora/save")
async def save_dual_lora_prompt(request):
    """Save a dual-lora prompt combination."""
    try:
        data = await request.json()
        name = data.get("name", "").strip()
        positive = data.get("positive", "")
        negative = data.get("negative", "")
        loaded_loras = data.get("loaded_loras", "")
        force = data.get("force", False)

        if not name:
            return web.json_response({"success": False, "message": "Name is required"})

        if not force and FileManager.prompt_exists("dual_lora_prompts", name):
            return web.json_response({"success": False, "already_exists": True,
                                      "message": f"A prompt named '{name}' already exists"})

        result = DualLora_PromptDrafterAPI.save_prompt(name, positive, negative, loaded_loras)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.get("/promptdrafter/dual_lora/load/{name}")
async def load_dual_lora_prompt(request):
    """Load a dual-lora prompt combination."""
    try:
        name = request.match_info.get("name", "")
        if not name:
            return web.json_response({"success": False, "message": "Name is required"})

        result = DualLora_PromptDrafterAPI.load_prompt(name)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.get("/promptdrafter/dual_lora/list")
async def list_dual_lora_prompts(request):
    """Get list of all saved dual-lora prompts."""
    try:
        result = DualLora_PromptDrafterAPI.list_prompts()
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.delete("/promptdrafter/dual_lora/delete/{name}")
async def delete_dual_lora_prompt(request):
    """Delete a saved dual-lora prompt."""
    try:
        name = request.match_info.get("name", "")
        if not name:
            return web.json_response({"success": False, "message": "Name is required"})

        result = DualLora_PromptDrafterAPI.delete_prompt(name)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.post("/promptdrafter/single/save")
async def save_single_prompt(request):
    """Save a single prompt."""
    try:
        data = await request.json()
        name = data.get("name", "").strip()
        prompt = data.get("prompt", "")
        force = data.get("force", False)

        if not name:
            return web.json_response({"success": False, "message": "Name is required"})

        if not force and FileManager.prompt_exists("single_prompts", name):
            return web.json_response({"success": False, "already_exists": True,
                                      "message": f"A prompt named '{name}' already exists"})

        result = Single_PromptDrafterAPI.save_prompt(name, prompt)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.get("/promptdrafter/single/load/{name}")
async def load_single_prompt(request):
    """Load a single prompt."""
    try:
        name = request.match_info.get("name", "")
        if not name:
            return web.json_response({"success": False, "message": "Name is required"})
        
        result = Single_PromptDrafterAPI.load_prompt(name)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.get("/promptdrafter/single/list")
async def list_single_prompts(request):
    """Get list of all saved single prompts."""
    try:
        result = Single_PromptDrafterAPI.list_prompts()
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.delete("/promptdrafter/single/delete/{name}")
async def delete_single_prompt(request):
    """Delete a saved single prompt."""
    try:
        name = request.match_info.get("name", "")
        if not name:
            return web.json_response({"success": False, "message": "Name is required"})
        
        result = Single_PromptDrafterAPI.delete_prompt(name)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.post("/promptdrafter/wildcard/save")
async def save_wildcard(request):
    """Save a wildcard list."""
    try:
        data = await request.json()
        name = data.get("name", "").strip()
        raw_text = data.get("raw_text", "")
        force = data.get("force", False)

        if not name:
            return web.json_response({"success": False, "message": "Name is required"})

        if not force and FileManager.prompt_exists("wildcards", name):
            return web.json_response({"success": False, "already_exists": True,
                                      "message": f"A wildcard named '{name}' already exists"})

        result = Wildcard_PromptDrafterAPI.save_wildcard(name, raw_text)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.get("/promptdrafter/wildcard/load/{name}")
async def load_wildcard(request):
    """Load a wildcard list."""
    try:
        name = request.match_info.get("name", "")
        if not name:
            return web.json_response({"success": False, "message": "Name is required"})
        
        result = Wildcard_PromptDrafterAPI.load_wildcard(name)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.get("/promptdrafter/wildcard/list")
async def list_wildcards(request):
    """Get list of all saved wildcards."""
    try:
        result = Wildcard_PromptDrafterAPI.list_wildcards()
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.delete("/promptdrafter/wildcard/delete/{name}")
async def delete_wildcard(request):
    """Delete a saved wildcard."""
    try:
        name = request.match_info.get("name", "")
        if not name:
            return web.json_response({"success": False, "message": "Name is required"})
        
        result = Wildcard_PromptDrafterAPI.delete_wildcard(name)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.post("/promptdrafter/wildcard/count")
async def get_wildcard_count(request):
    """Get the number of values in wildcard text."""
    try:
        data = await request.json()
        raw_text = data.get("raw_text", "")
        
        result = Wildcard_PromptDrafterAPI.get_value_count(raw_text)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.post("/promptdrafter/wildcard/reset")
async def reset_wildcard_sequential(request):
    """Reset sequential index for a wildcard node."""
    try:
        data = await request.json()
        unique_id = data.get("unique_id", "")
        
        result = Wildcard_PromptDrafterAPI.reset_sequential(unique_id)
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


@PromptServer.instance.routes.post("/promptdrafter/parse_wildcards")
async def parse_wildcards_from_text(request):
    """Parse wildcard names from prompt text."""
    try:
        data = await request.json()
        text = data.get("text", "")
        
        wildcards = WildcardParser.extract_wildcard_names(text)
        return web.json_response({
            "success": True,
            "wildcards": wildcards
        })
    except Exception as e:
        return web.json_response({"success": False, "message": str(e)})


print(f"[PromptDrafter] Loaded v{__version__}")
