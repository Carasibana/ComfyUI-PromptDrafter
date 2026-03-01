/**
 * PromptDrafter LoRA Sync — Bi-directional LoRA state management
 *
 * Handles the "prompt_drafter_teleport" event fired by the Python node
 * when load_trigger == "load".
 *
 * On receiving the event this script performs TWO updates:
 *   1. Always: Update the PromptDrafter node's own widgets
 *   2. Only when push_lora_on_load is true AND lora_string slot has a wire:
 *      Trace the wire back to the upstream LoRA Manager and update its widget
 *
 * No return wire is created — the DAG remains acyclic.
 */

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

app.registerExtension({
    name: "PromptDrafter.LoraSync",

    async setup() {

        api.addEventListener("prompt_drafter_teleport", (event) => {
            const {
                drafter_node_id,
                positive_prompt,
                negative_prompt,
                lora_string,
                push_lora_on_load,
            } = event.detail;

            // --- STEP 1: Find the PromptDrafter node ---
            const drafterNode = app.graph.getNodeById(
                parseInt(drafter_node_id)
            );
            if (!drafterNode) {
                console.warn("[PromptDrafter] Could not find node ID:",
                    drafter_node_id);
                return;
            }

            // --- STEP 2: Update PromptDrafter's own widgets ---
            // This always happens regardless of wire state or push_lora_on_load.
            setWidgetValue(drafterNode, "positive_prompt", positive_prompt);
            setWidgetValue(drafterNode, "negative_prompt", negative_prompt);
            setWidgetValue(drafterNode, "lora_string", lora_string);
            drafterNode.setDirtyCanvas(true, true);

            // --- STEP 3: Check push_lora_on_load flag ---
            // If false, skip teleport silently — same as no wire.
            if (!push_lora_on_load) {
                console.log("[PromptDrafter] push_lora_on_load is OFF — " +
                    "LoRA Manager teleport skipped.");
                return;
            }

            // --- STEP 4: Check if lora_string slot has a wire ---
            // If not wired, silently skip — this is not an error.
            const loraInputSlot = drafterNode.inputs?.find(
                i => i.name === "lora_string"
            );

            if (!loraInputSlot ||
                loraInputSlot.link === null ||
                loraInputSlot.link === undefined) {
                console.log("[PromptDrafter] No wire on lora_string — " +
                    "LoRA Manager teleport skipped.");
                return;
            }

            // --- STEP 5: Trace wire to upstream LoRA Manager node ---
            // The upstream node may be any LoRA node type.
            // We do not branch on node type — the sniffer handles all cases.
            const link = app.graph.links[loraInputSlot.link];
            if (!link) {
                console.warn("[PromptDrafter] Teleport aborted: " +
                    "link object not found.");
                return;
            }

            const targetNode = app.graph.getNodeById(link.origin_id);
            if (!targetNode) {
                console.warn("[PromptDrafter] Teleport aborted: " +
                    "upstream node not found.");
                return;
            }

            // --- STEP 6: Find correct widget on LoRA Manager ---
            const targetWidget = findLoraWidget(targetNode);
            if (!targetWidget) {
                console.error("[PromptDrafter] Teleport aborted: could not " +
                    "identify target widget on node:", targetNode.type);
                return;
            }

            // --- STEP 7: Update LoRA Manager widget ---
            targetWidget.value = lora_string;
            if (typeof targetWidget.callback === "function") {
                targetWidget.callback(lora_string);
            }
            targetNode.setDirtyCanvas(true, true);

            console.log(
                `[PromptDrafter] Teleported to '${targetNode.type}' ` +
                `widget '${targetWidget.name}'`
            );
        });
    }
});

/**
 * setWidgetValue()
 *
 * Sets a named widget's value on a node and fires its callback.
 * Safe to call even if the widget is currently converted to an input
 * (i.e. has a wire connected) — in that case it is a no-op since
 * the widget will not be present in node.widgets.
 */
function setWidgetValue(node, widgetName, value) {
    const widget = node.widgets?.find(w => w.name === widgetName);
    if (!widget) return; // Wired — no widget to update, wire handles the value
    widget.value = value;
    if (typeof widget.callback === "function") {
        widget.callback(value);
    }
}

/**
 * findLoraWidget()
 *
 * Finds the most likely LoRA text input widget on a target node
 * WITHOUT hardcoding widget names. Works across all LoRA node types.
 *
 * Priority order:
 *   1. Only one text-type widget exists → unambiguous
 *   2. Widget name contains "lora" (case-insensitive)
 *   3. Widget name contains "text", "input", "list", or "prompt"
 *   4. Widget value already contains "<lora:" — lowest priority,
 *      useless on empty fields but useful as a last named check
 *   5. First textarea/customtext widget (absolute last resort)
 *
 * Content-sniffing is lowest priority because the field may be
 * empty on a fresh workflow. Name-based matching is always reliable.
 */
function findLoraWidget(node) {
    if (!node.widgets || node.widgets.length === 0) return null;

    const textWidgets = node.widgets.filter(w =>
        w.type === "customtext" ||
        w.type === "text" ||
        (w.element && w.element.tagName === "TEXTAREA") ||
        (w.inputEl && w.inputEl.tagName === "TEXTAREA")
    );

    if (textWidgets.length === 0) return null;

    // Priority 1: Only one candidate — unambiguous
    if (textWidgets.length === 1) return textWidgets[0];

    // Priority 2: Name contains "lora"
    const loraNameMatch = textWidgets.find(w =>
        w.name?.toLowerCase().includes("lora")
    );
    if (loraNameMatch) return loraNameMatch;

    // Priority 3: Name contains common field identifiers
    const genericNameMatch = textWidgets.find(w => {
        const n = w.name?.toLowerCase() ?? "";
        return n.includes("text")  ||
               n.includes("input") ||
               n.includes("list")  ||
               n.includes("prompt");
    });
    if (genericNameMatch) return genericNameMatch;

    // Priority 4: Value contains lora syntax (populated fields only)
    const contentMatch = textWidgets.find(w =>
        String(w.value ?? "").includes("<lora:")
    );
    if (contentMatch) return contentMatch;

    // Priority 5: Absolute last resort
    return textWidgets[0];
}
