/**
 * ComfyUI-PromptDrafter Frontend
 * Handles custom UI elements, dynamic ports, keyboard shortcuts, and save/load functionality.
 */

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { ComfyDialog } from "../../scripts/ui.js";
import { ComfyWidgets } from "../../scripts/widgets.js";

// ============================================================================
// Constants
// ============================================================================

const COLORS = {
    positive: "#2d5a27",      // Green for positive prompts
    negative: "#5a2727",      // Red for negative prompts
    neutral: "#4a4a4a",       // Silver/gray for single prompts
    wildcard: "#4a2d5a",      // Purple for wildcards
    border: {
        positive: "#4a9f3d",
        negative: "#9f3d3d",
        neutral: "#8a8a8a",
        wildcard: "#8a4a9f"
    }
};

const WILDCARD_PATTERN = /\{wildcard_([a-zA-Z0-9_]+)\}/g;

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Extract wildcard names from text
 */
function extractWildcards(text) {
    const wildcards = new Set();
    let match;
    const pattern = new RegExp(WILDCARD_PATTERN.source, 'g');
    while ((match = pattern.exec(text)) !== null) {
        wildcards.add(`wildcard_${match[1]}`);
    }
    return Array.from(wildcards);
}

/**
 * Debounce function to limit rapid calls
 */
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

/**
 * Get the next wildcard number based on existing wildcards in text
 * Returns {wildcard_01} if none exist, or {wildcard_XX} where XX is next number
 */
function getNextWildcardPlaceholder(text) {
    const matches = text.match(/\{wildcard_(\d+)\}/g) || [];
    if (matches.length === 0) {
        return "{wildcard_01}";
    }
    
    const numbers = matches.map(m => {
        const num = m.match(/\d+/)[0];
        return parseInt(num, 10);
    });
    
    const maxNum = Math.max(...numbers);
    const nextNum = maxNum + 1;
    return `{wildcard_${String(nextNum).padStart(2, '0')}}`;
}

/**
 * Show a notification popup using ComfyUI's notification system
 */
function showNotification(message, type = "info") {
    if (app.ui && app.ui.dialog) {
        app.ui.dialog.show(message);
    } else {
        console.log(`[${type.toUpperCase()}] ${message}`);
    }
}

/**
 * Show a themed ComfyUI confirmation dialog (non-blocking).
 * @param {string}   message   - Message to display
 * @param {Function} onConfirm - Called if user clicks Overwrite
 * @param {Function} onCancel  - Called if user clicks Cancel
 */
function showConfirmDialog(message, onConfirm, onCancel) {
    const makeBtn = (label, onClick) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = label;
        btn.style.cssText = "margin: 4px 6px; padding: 6px 16px; cursor: pointer;";
        btn.onclick = onClick;
        return btn;
    };

    const dialog = new ComfyDialog("div", [
        makeBtn("Overwrite", () => { dialog.close(); onConfirm(); }),
        makeBtn("Cancel",    () => { dialog.close(); onCancel(); })
    ]);
    dialog.show(message);
}

/**
 * Temporarily change a button widget's label, then restore after a delay.
 * @param {object} widget       - The LiteGraph button widget
 * @param {string} flashLabel   - Text to show (e.g. "Saved!")
 * @param {string} restoreLabel - Text to restore after the duration
 * @param {number} duration     - Duration in ms (default 1500)
 */
function flashButton(widget, flashLabel, restoreLabel, duration = 1500) {
    if (!widget) return;
    widget.label = flashLabel;
    setTimeout(() => { widget.label = restoreLabel; }, duration);
}

// ============================================================================
// API Functions
// ============================================================================

const PromptDrafterAPI = {
    // Dual Prompt API
    async saveDualPrompt(name, positive, negative, force = false) {
        const response = await api.fetchApi("/promptdrafter/dual/save", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, positive, negative, force })
        });
        return await response.json();
    },

    async loadDualPrompt(name) {
        const response = await api.fetchApi(`/promptdrafter/dual/load/${encodeURIComponent(name)}`);
        return await response.json();
    },

    async listDualPrompts() {
        const response = await api.fetchApi("/promptdrafter/dual/list");
        return await response.json();
    },

    // Single Prompt API
    async saveSinglePrompt(name, prompt, force = false) {
        const response = await api.fetchApi("/promptdrafter/single/save", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, prompt, force })
        });
        return await response.json();
    },

    async loadSinglePrompt(name) {
        const response = await api.fetchApi(`/promptdrafter/single/load/${encodeURIComponent(name)}`);
        return await response.json();
    },

    async listSinglePrompts() {
        const response = await api.fetchApi("/promptdrafter/single/list");
        return await response.json();
    },

    // Wildcard API
    async saveWildcard(name, rawText, force = false) {
        const response = await api.fetchApi("/promptdrafter/wildcard/save", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, raw_text: rawText, force })
        });
        return await response.json();
    },

    async loadWildcard(name) {
        const response = await api.fetchApi(`/promptdrafter/wildcard/load/${encodeURIComponent(name)}`);
        return await response.json();
    },

    async listWildcards() {
        const response = await api.fetchApi("/promptdrafter/wildcard/list");
        return await response.json();
    },

    // Dual Lora Prompt API
    async saveDualLoraPrompt(name, positive, negative, loadedLoras, force = false) {
        const response = await api.fetchApi("/promptdrafter/dual_lora/save", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, positive, negative, loaded_loras: loadedLoras, force })
        });
        return await response.json();
    },

    async loadDualLoraPrompt(name) {
        const response = await api.fetchApi(`/promptdrafter/dual_lora/load/${encodeURIComponent(name)}`);
        return await response.json();
    },

    async listDualLoraPrompts() {
        const response = await api.fetchApi("/promptdrafter/dual_lora/list");
        return await response.json();
    },

    async getWildcardCount(rawText) {
        const response = await api.fetchApi("/promptdrafter/wildcard/count", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ raw_text: rawText })
        });
        return await response.json();
    }
};

// ============================================================================
// Dynamic Wildcard Port Management
// ============================================================================

/**
 * Update dynamic wildcard input ports based on text content
 * Does NOT resize the node - user controls node size
 */
function updateWildcardPorts(node, texts) {
    // Combine all texts and extract wildcards
    const combinedText = Array.isArray(texts) ? texts.join(" ") : texts;
    const requiredWildcards = extractWildcards(combinedText);
    
    // Get current wildcard inputs
    const currentWildcardInputs = [];
    if (node.inputs) {
        for (let i = 0; i < node.inputs.length; i++) {
            const input = node.inputs[i];
            if (input.name.startsWith("wildcard_")) {
                currentWildcardInputs.push(input.name);
            }
        }
    }
    
    // Find wildcards to add and remove
    const toAdd = requiredWildcards.filter(w => !currentWildcardInputs.includes(w));
    const toRemove = currentWildcardInputs.filter(w => !requiredWildcards.includes(w));
    
    // Remove unused wildcard inputs
    for (const name of toRemove) {
        const index = node.inputs.findIndex(i => i.name === name);
        if (index !== -1) {
            node.removeInput(index);
        }
    }
    
    // Add new wildcard inputs
    for (const name of toAdd) {
        node.addInput(name, "STRING");
    }
    
    // Just mark canvas dirty, do NOT resize node
    if (toAdd.length > 0 || toRemove.length > 0) {
        app.graph.setDirtyCanvas(true, true);
    }
}

// ============================================================================
// Node Registration: Dual Prompt Drafter
// ============================================================================

app.registerExtension({
    name: "PromptDrafter.DualPromptDrafter",
    
    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== "DualPromptDrafter" && nodeData.name !== "Dual_PromptDrafter") return;
        
        // Override node display name
        nodeData.display_name = "Dual Prompts - PromptDrafter";
        if (nodeType.prototype) {
            nodeType.prototype.title = "Dual Prompts - PromptDrafter";
        }
        
        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function() {
            if (onNodeCreated) {
                onNodeCreated.apply(this, arguments);
            }
            
            const node = this;
            
            // Find text widgets
            const positiveWidget = node.widgets.find(w => w.name === "positive_prompt");
            const negativeWidget = node.widgets.find(w => w.name === "negative_prompt");
            const nameWidget = node.widgets.find(w => w.name === "prompt_name");
            const loadWidget = node.widgets.find(w => w.name === "load_prompt");
            
            // Set border colors for drawing
            if (positiveWidget) positiveWidget.borderColor = COLORS.border.positive;
            if (negativeWidget) negativeWidget.borderColor = COLORS.border.negative;
            
            // ========== COLLAPSE/EXPAND STATE ==========
            // Track collapsed state for each text widget
            node.positiveCollapsed = false;
            node.negativeCollapsed = false;
            // Store original heights for restoration
            node.positiveOriginalHeight = null;
            node.negativeOriginalHeight = null;
            // Button dimensions for collapse/expand toggles
            const TOGGLE_BTN_SIZE = 18;
            const TOGGLE_BTN_MARGIN = 8;
            
            // Store button bounds for click detection
            node.positiveToggleBounds = null;
            node.negativeToggleBounds = null;
            
            // ~2 lines of text target. We set this on the DOM element then
            // read back the actual rendered height (browser may clamp higher)
            // and use THAT as computedHeight so the border formula matches.
            const COLLAPSED_HEIGHT = 50;
            const BUFFER_VALUE = 20;

            // Helper: apply collapsed or expanded height to a widget's DOM element.
            const applyWidgetHeight = (widget, collapsed) => {
                const el = widget.element || widget.inputEl;
                
                if (collapsed) {
                    if (el) {
                        el.style.setProperty('--comfy-widget-min-height', String(COLLAPSED_HEIGHT));
                        el.style.setProperty('--comfy-widget-max-height', String(COLLAPSED_HEIGHT));
                        el.style.height = `${COLLAPSED_HEIGHT}px`;
                        el.style.minHeight = `${COLLAPSED_HEIGHT}px`;
                        el.style.maxHeight = `${COLLAPSED_HEIGHT}px`;
                        el.style.overflow = 'hidden';
                        // Read back the actual rendered height after the browser
                        // applies its own minimums — this is what the border must match.
                        requestAnimationFrame(() => {
                            const actualH = el.offsetHeight;
                            
                            // computedHeight feeds into the border as (computedHeight - BUFFER_VALUE), so we need to add the buffer back to get the full height including the border area.
                            // so we store actualH + BUFFER_VALUE so the border bottom aligns exactly.
                            widget._collapsedActualHeight = actualH + BUFFER_VALUE;
                            widget.computedHeight = actualH + BUFFER_VALUE;
                            node.setDirtyCanvas(true, true);
                        });
                    }
                    // Set a provisional value immediately so the first frame isn't wrong
                    widget._collapsedActualHeight = COLLAPSED_HEIGHT + BUFFER_VALUE;
                    widget.computedHeight = COLLAPSED_HEIGHT + BUFFER_VALUE;
                } else {
                    if (el) {
                        el.style.removeProperty('--comfy-widget-min-height');
                        el.style.removeProperty('--comfy-widget-max-height');
                        el.style.height = '';
                        el.style.minHeight = '';
                        el.style.maxHeight = '';
                        el.style.overflow = '';
                    }
                    widget._collapsedActualHeight = null;
                    // Let the layout engine restore natural height
                    if (widget._naturalComputedHeight) {
                        widget.computedHeight = widget._naturalComputedHeight;
                    }
                }
            };

            // Function to toggle collapse state.
            node.togglePositiveCollapse = () => {
                if (!positiveWidget) return;
                if (!node.positiveCollapsed) {
                    // Snapshot natural height before collapsing
                    positiveWidget._naturalComputedHeight = positiveWidget.computedHeight || 100;
                }
                node.positiveCollapsed = !node.positiveCollapsed;
                applyWidgetHeight(positiveWidget, node.positiveCollapsed);
                
                // Show button and adjust spacer when expanded; hide button and take space with spacer when collapsed
                const addPosBtn = node.widgets.find(w => w.name === "add_pos_wildcard_btn");
                const posSpacer = node.widgets.find(w => w.name === "pos_spacer_widget");
                
                if (addPosBtn) {
                    addPosBtn.hidden = node.positiveCollapsed;
                }
                if (posSpacer) {
                    // When collapsed, spacer takes up the space the button would have, plus extra margin
                    posSpacer.computedHeight = node.positiveCollapsed ? 35 : 0;
                }
                
                node.setDirtyCanvas(true, true);
            };
            
            node.toggleNegativeCollapse = () => {
                if (!negativeWidget) return;
                if (!node.negativeCollapsed) {
                    negativeWidget._naturalComputedHeight = negativeWidget.computedHeight || 100;
                }
                node.negativeCollapsed = !node.negativeCollapsed;
                applyWidgetHeight(negativeWidget, node.negativeCollapsed);
                
                // Show button and adjust spacer when expanded; hide button and take space with spacer when collapsed
                const addNegBtn = node.widgets.find(w => w.name === "add_neg_wildcard_btn");
                const negSpacer = node.widgets.find(w => w.name === "neg_spacer_widget");
                
                if (addNegBtn) {
                    addNegBtn.hidden = node.negativeCollapsed;
                }
                if (negSpacer) {
                    // When collapsed, spacer takes up the space the button would have, plus extra margin
                    negSpacer.computedHeight = node.negativeCollapsed ? 35 : 0;
                }
                
                node.setDirtyCanvas(true, true);
            };
            
            // Debounced wildcard port update (no resize)
            const debouncedUpdatePorts = debounce(() => {
                const positiveText = positiveWidget ? positiveWidget.value : "";
                const negativeText = negativeWidget ? negativeWidget.value : "";
                updateWildcardPorts(node, [positiveText, negativeText]);
            }, 300);
            
            // Text change handler
            node.onTextChange = (name, value) => {
                debouncedUpdatePorts();
            };
            
            // Override widget callbacks to trigger port updates
            if (positiveWidget) {
                const originalCallback = positiveWidget.callback;
                positiveWidget.callback = (value) => {
                    if (originalCallback) originalCallback(value);
                    node.onTextChange("positive_prompt", value);
                };
            }
            
            if (negativeWidget) {
                const originalCallback = negativeWidget.callback;
                negativeWidget.callback = (value) => {
                    if (originalCallback) originalCallback(value);
                    node.onTextChange("negative_prompt", value);
                };
            }
            
            // Add "Add Wildcard" button for positive prompt (after positive_prompt widget)
            if (positiveWidget) {
                const positiveIndex = node.widgets.indexOf(positiveWidget);
                const addPosBtn = node.addWidget("button", "add_pos_wildcard_btn", "Add Wildcard to Prompt", () => {
                    if (positiveWidget) {
                        const nextWildcard = getNextWildcardPlaceholder(positiveWidget.value);
                        positiveWidget.value += (positiveWidget.value ? " " : "") + nextWildcard;
                        if (positiveWidget.callback) {
                            positiveWidget.callback(positiveWidget.value);
                        }
                        debouncedUpdatePorts();
                    }
                });
                if (addPosBtn) {
                    addPosBtn.label = "Add Wildcard to Prompt";
                }
                // Move button to after positive widget
                if (positiveIndex >= 0) {
                    node.widgets.splice(node.widgets.length - 1, 1);
                    node.widgets.splice(positiveIndex + 1, 0, addPosBtn);
                }
                
                // Add invisible spacer widget after button for collapsed state spacing
                const posSpacer = node.addWidget("text", "pos_spacer_widget", "");
                posSpacer.computedHeight = 0; // Initially no height
                posSpacer.draw = () => {}; // Don't render anything
                if (posSpacer.element) {
                    posSpacer.element.style.display = 'none';
                }
                if (positiveIndex >= 0) {
                    node.widgets.splice(node.widgets.length - 1, 1);
                    node.widgets.splice(positiveIndex + 2, 0, posSpacer);
                }
            }
            
            // Add "Add Wildcard" button for negative prompt (after negative_prompt widget)
            if (negativeWidget) {
                const negativeIndex = node.widgets.indexOf(negativeWidget);
                const addNegBtn = node.addWidget("button", "add_neg_wildcard_btn", "Add Wildcard to Prompt", () => {
                    if (negativeWidget) {
                        const nextWildcard = getNextWildcardPlaceholder(negativeWidget.value);
                        negativeWidget.value += (negativeWidget.value ? " " : "") + nextWildcard;
                        if (negativeWidget.callback) {
                            negativeWidget.callback(negativeWidget.value);
                        }
                        debouncedUpdatePorts();
                    }
                });
                if (addNegBtn) {
                    addNegBtn.label = "Add Wildcard to Prompt";
                }
                // Move button to after negative widget
                if (negativeIndex >= 0) {
                    node.widgets.splice(node.widgets.length - 1, 1);
                    node.widgets.splice(negativeIndex + 1, 0, addNegBtn);
                }
                
                // Add invisible spacer widget after button for collapsed state spacing
                const negSpacer = node.addWidget("text", "neg_spacer_widget", "");
                negSpacer.computedHeight = 0; // Initially no height
                negSpacer.draw = () => {}; // Don't render anything
                if (negSpacer.element) {
                    negSpacer.element.style.display = 'none';
                }
                if (negativeIndex >= 0) {
                    node.widgets.splice(node.widgets.length - 1, 1);
                    node.widgets.splice(negativeIndex + 2, 0, negSpacer);
                }
            }
            
            // Guard to prevent name callback firing during programmatic load
            let suppressNameCallback = false;

            // Shared save logic for Dual node
            const performDualSave = async (force) => {
                const name = nameWidget ? nameWidget.value.trim() : "";
                if (!name) {
                    showNotification("Please enter a name to save the prompts");
                    return;
                }
                const positive = positiveWidget ? positiveWidget.value : "";
                const negative = negativeWidget ? negativeWidget.value : "";
                const result = await PromptDrafterAPI.saveDualPrompt(name, positive, negative, force);
                if (result.success) {
                    await refreshAndSelectDual(node, name);
                    flashButton(saveBtn, "Saved!", "Save Prompts");
                } else if (result.already_exists) {
                    showConfirmDialog(
                        `A prompt named "${name}" already exists. Overwrite it?`,
                        async () => {
                            // Overwrite confirmed
                            const forceResult = await PromptDrafterAPI.saveDualPrompt(name, positive, negative, true);
                            if (forceResult.success) {
                                await refreshAndSelectDual(node, name);
                                flashButton(saveBtn, "Saved!", "Save Prompts");
                            }
                        },
                        () => {
                            // User cancelled — clear the name field to avoid confusion
                            suppressNameCallback = true;
                            if (nameWidget) nameWidget.value = "";
                            suppressNameCallback = false;
                            flashButton(saveBtn, "Not Saved", "Save Prompts");
                        }
                    );
                }
            };

            // Add Save button
            const saveBtn = node.addWidget("button", "save_prompt_btn", "Save Prompts", async () => {
                const name = nameWidget ? nameWidget.value.trim() : "";
                // If the name matches what's already loaded, skip the exists check (intentional overwrite)
                const alreadyLoaded = loadWidget && loadWidget.value && loadWidget.value === name;
                await performDualSave(alreadyLoaded);
            });
            if (saveBtn) {
                saveBtn.label = "Save Prompts";
            }

            // When the name field is changed, reset the dropdown and trigger save
            if (nameWidget) {
                const originalNameCallback = nameWidget.callback;
                nameWidget.callback = async (value) => {
                    if (suppressNameCallback) return;
                    if (originalNameCallback) originalNameCallback(value);
                    // Reset dropdown first to reflect unsaved state
                    if (loadWidget) {
                        loadWidget.value = "";
                        app.graph.setDirtyCanvas(true, true);
                    }
                    // Entering a name implies intent to save — always check for overwrite
                    await performDualSave(false);
                };
            }

            // Handle load dropdown change
            if (loadWidget) {
                const originalCallback = loadWidget.callback;
                loadWidget.callback = async (value) => {
                    if (originalCallback) originalCallback(value);
                    
                    if (value) {
                        const result = await PromptDrafterAPI.loadDualPrompt(value);
                        if (result.success && result.data) {
                            if (positiveWidget) positiveWidget.value = result.data.positive || "";
                            if (negativeWidget) negativeWidget.value = result.data.negative || "";
                            // Suppress name callback so loading doesn't trigger a save
                            suppressNameCallback = true;
                            if (nameWidget) nameWidget.value = result.data.name || value;
                            suppressNameCallback = false;
                            
                            // Update wildcard ports (no resize)
                            debouncedUpdatePorts();
                        }
                    }
                };
            }
            
            // Initial port update
            setTimeout(debouncedUpdatePorts, 100);
            
            // ========== COLLAPSE BUTTON CLICK HANDLER ==========
            // Override onMouseDown to detect clicks on toggle buttons
            const originalOnMouseDown = node.onMouseDown;
            node.onMouseDown = function(e, localPos, graphCanvas) {
                // Check if click is on positive toggle button
                if (node.positiveToggleBounds) {
                    const b = node.positiveToggleBounds;
                    if (localPos[0] >= b.x && localPos[0] <= b.x + b.width &&
                        localPos[1] >= b.y && localPos[1] <= b.y + b.height) {
                        node.togglePositiveCollapse();
                        return true; // Consume the event
                    }
                }
                
                // Check if click is on negative toggle button
                if (node.negativeToggleBounds) {
                    const b = node.negativeToggleBounds;
                    if (localPos[0] >= b.x && localPos[0] <= b.x + b.width &&
                        localPos[1] >= b.y && localPos[1] <= b.y + b.height) {
                        node.toggleNegativeCollapse();
                        return true; // Consume the event
                    }
                }
                
                // Call original handler if exists
                if (originalOnMouseDown) {
                    return originalOnMouseDown.call(this, e, localPos, graphCanvas);
                }
            };
        };
        // Custom drawing for colored borders and collapse/expand buttons (DualPromptDrafter)
        const onDrawForeground = nodeType.prototype.onDrawForeground;
        nodeType.prototype.onDrawForeground = function(ctx) {
            // Call original onDrawForeground if it exists
            if (onDrawForeground) {
                onDrawForeground.apply(this, arguments);
            }
            
            // Don't draw custom elements if node is collapsed
            if (this.collapsed) return;
            
            // Re-enforce the measured collapsed height every frame.
            const posW = this.widgets ? this.widgets.find(w => w.name === "positive_prompt") : null;
            const negW = this.widgets ? this.widgets.find(w => w.name === "negative_prompt") : null;
            if (posW && this.positiveCollapsed && posW._collapsedActualHeight) {
                posW.computedHeight = posW._collapsedActualHeight;
            }
            if (negW && this.negativeCollapsed && negW._collapsedActualHeight) {
                negW.computedHeight = negW._collapsedActualHeight;
            }
            
            const TOGGLE_BTN_SIZE = 20;
            // Button is centered on the TOP border line of each widget,
            // so it sits half above / half below the border — always on top of the widget fill.
            const TOGGLE_BTN_RIGHT_OFFSET = 28; // distance from right edge of node
            
            for (const widget of this.widgets || []) {
                const widgetY = widget.last_y;
                if (widgetY === undefined || widgetY === null) continue;
                if (!widget.borderColor) continue;

                const widgetHeight = Math.max(20, (widget.computedHeight || 40) - 12);
                const widgetX = 6;
                const widgetWidth = this.size[0] - 12;
                
                // Draw colored border
                ctx.save();
                ctx.strokeStyle = widget.borderColor;
                ctx.lineWidth = 3;
                ctx.strokeRect(widgetX, widgetY + 6, widgetWidth, widgetHeight);
                ctx.restore();
                
                // Button is centered on the top border line of the widget
                const borderTopY = widgetY + 6; // the y of the top border line
                const btnX = widgetX + widgetWidth - TOGGLE_BTN_RIGHT_OFFSET;
                const btnY = borderTopY - TOGGLE_BTN_SIZE / 2; // straddle the border line
                
                const isPositive = widget.name === "positive_prompt";
                const isCollapsed = isPositive ? this.positiveCollapsed : this.negativeCollapsed;
                
                // Store button bounds for click detection (in node-local coords)
                const bounds = { x: btnX, y: btnY, width: TOGGLE_BTN_SIZE, height: TOGGLE_BTN_SIZE };
                if (isPositive) {
                    this.positiveToggleBounds = bounds;
                } else {
                    this.negativeToggleBounds = bounds;
                }
                
                ctx.save();
                
                // Button background — solid dark fill so it covers whatever is behind it
                ctx.fillStyle = "#1a1a1a";
                ctx.beginPath();
                ctx.roundRect(btnX, btnY, TOGGLE_BTN_SIZE, TOGGLE_BTN_SIZE, 4);
                ctx.fill();
                
                // Button border in the widget's accent color
                ctx.strokeStyle = widget.borderColor;
                ctx.lineWidth = 2;
                ctx.stroke();
                
                // Draw chevron
                ctx.fillStyle = "#ffffff";
                const cx = btnX + TOGGLE_BTN_SIZE / 2;
                const cy = btnY + TOGGLE_BTN_SIZE / 2;
                
                ctx.beginPath();
                if (isCollapsed) {
                    // ▶ right-pointing
                    ctx.moveTo(cx - 3, cy - 5);
                    ctx.lineTo(cx + 4, cy);
                    ctx.lineTo(cx - 3, cy + 5);
                } else {
                    // ▼ down-pointing
                    ctx.moveTo(cx - 5, cy - 3);
                    ctx.lineTo(cx + 5, cy - 3);
                    ctx.lineTo(cx, cy + 4);
                }
                ctx.closePath();
                ctx.fill();
                
                ctx.restore();
            }
        };
    }
});

/**
 * Refresh the dual prompt load dropdown and select the given name.
 */
async function refreshAndSelectDual(node, name) {
    const loadWidget = node.widgets.find(w => w.name === "load_prompt");
    if (loadWidget) {
        const result = await PromptDrafterAPI.listDualPrompts();
        if (result.success) {
            loadWidget.options.values = ["", ...result.prompts];
            loadWidget.value = name;
            app.graph.setDirtyCanvas(true, true);
        }
    }
}

// ============================================================================
// Node Registration: Single Prompt Drafter
// ============================================================================

app.registerExtension({
    name: "PromptDrafter.SinglePromptDrafter",
    
    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== "SinglePromptDrafter" && nodeData.name !== "Single_PromptDrafter") return;
        
        // Override node display name
        nodeData.display_name = "Single Prompt - PromptDrafter";
        if (nodeType.prototype) {
            nodeType.prototype.title = "Single Prompt - PromptDrafter";
        }
        
        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function() {
            if (onNodeCreated) {
                onNodeCreated.apply(this, arguments);
            }
            
            const node = this;
            
            // Find widgets
            const promptWidget = node.widgets.find(w => w.name === "prompt");
            const nameWidget = node.widgets.find(w => w.name === "prompt_name");
            const loadWidget = node.widgets.find(w => w.name === "load_prompt");
            
            // Set border color (neutral silver)
            if (promptWidget) promptWidget.borderColor = COLORS.border.neutral;
            
            // Debounced wildcard port update (no resize)
            const debouncedUpdatePorts = debounce(() => {
                const text = promptWidget ? promptWidget.value : "";
                updateWildcardPorts(node, text);
            }, 300);
            
            // Text change handler
            node.onTextChange = (name, value) => {
                debouncedUpdatePorts();
            };
            
            // Override widget callback
            if (promptWidget) {
                const originalCallback = promptWidget.callback;
                promptWidget.callback = (value) => {
                    if (originalCallback) originalCallback(value);
                    node.onTextChange("prompt", value);
                };
            }
            
            // Add "Add Wildcard" button (after prompt widget)
            if (promptWidget) {
                const promptIndex = node.widgets.indexOf(promptWidget);
                const addWildcardBtn = node.addWidget("button", "add_prompt_wildcard_btn", "Add Wildcard to Prompt", () => {
                    if (promptWidget) {
                        const nextWildcard = getNextWildcardPlaceholder(promptWidget.value);
                        promptWidget.value += (promptWidget.value ? " " : "") + nextWildcard;
                        if (promptWidget.callback) {
                            promptWidget.callback(promptWidget.value);
                        }
                        debouncedUpdatePorts();
                    }
                });
                if (addWildcardBtn) {
                    addWildcardBtn.label = "Add Wildcard to Prompt";
                }
                // Move button to after prompt widget
                if (promptIndex >= 0) {
                    node.widgets.splice(node.widgets.length - 1, 1);
                    node.widgets.splice(promptIndex + 1, 0, addWildcardBtn);
                }
            }
            
            // Guard to prevent name callback firing during programmatic load
            let suppressNameCallback = false;

            // Shared save logic for Single node
            const performSingleSave = async (force) => {
                const name = nameWidget ? nameWidget.value.trim() : "";
                if (!name) {
                    showNotification("Please enter a name to save the prompt");
                    return;
                }
                const prompt = promptWidget ? promptWidget.value : "";
                const result = await PromptDrafterAPI.saveSinglePrompt(name, prompt, force);
                if (result.success) {
                    await refreshAndSelectSingle(node, name);
                    flashButton(saveBtn, "Saved!", "Save Prompt");
                } else if (result.already_exists) {
                    showConfirmDialog(
                        `A prompt named "${name}" already exists. Overwrite it?`,
                        async () => {
                            // Overwrite confirmed
                            const forceResult = await PromptDrafterAPI.saveSinglePrompt(name, prompt, true);
                            if (forceResult.success) {
                                await refreshAndSelectSingle(node, name);
                                flashButton(saveBtn, "Saved!", "Save Prompt");
                            }
                        },
                        () => {
                            // User cancelled — clear the name field to avoid confusion
                            suppressNameCallback = true;
                            if (nameWidget) nameWidget.value = "";
                            suppressNameCallback = false;
                            flashButton(saveBtn, "Not Saved", "Save Prompt");
                        }
                    );
                }
            };

            // Add Save button
            const saveBtn = node.addWidget("button", "save_prompt_btn", "Save Prompt", async () => {
                const name = nameWidget ? nameWidget.value.trim() : "";
                const alreadyLoaded = loadWidget && loadWidget.value && loadWidget.value === name;
                await performSingleSave(alreadyLoaded);
            });
            if (saveBtn) {
                saveBtn.label = "Save Prompt";
            }

            // When the name field is changed, reset the dropdown and trigger save
            if (nameWidget) {
                const originalNameCallback = nameWidget.callback;
                nameWidget.callback = async (value) => {
                    if (suppressNameCallback) return;
                    if (originalNameCallback) originalNameCallback(value);
                    // Reset dropdown first to reflect unsaved state
                    if (loadWidget) {
                        loadWidget.value = "";
                        app.graph.setDirtyCanvas(true, true);
                    }
                    // Entering a name implies intent to save — always check for overwrite
                    await performSingleSave(false);
                };
            }

            // Handle load dropdown change
            if (loadWidget) {
                const originalCallback = loadWidget.callback;
                loadWidget.callback = async (value) => {
                    if (originalCallback) originalCallback(value);
                    
                    if (value) {
                        const result = await PromptDrafterAPI.loadSinglePrompt(value);
                        if (result.success && result.data) {
                            if (promptWidget) promptWidget.value = result.data.prompt || "";
                            // Suppress name callback so loading doesn't trigger a save
                            suppressNameCallback = true;
                            if (nameWidget) nameWidget.value = result.data.name || value;
                            suppressNameCallback = false;
                            
                            debouncedUpdatePorts();
                        }
                    }
                };
            }
            
            // Initial port update
            setTimeout(debouncedUpdatePorts, 100);
        };
        
        // Custom drawing for colored border (SinglePromptDrafter)
        const onDrawForeground = nodeType.prototype.onDrawForeground;
        nodeType.prototype.onDrawForeground = function(ctx) {
            if (onDrawForeground) {
                onDrawForeground.apply(this, arguments);
            }
            
            // Don't draw outlines if node is collapsed
            if (this.collapsed) return;
            
            for (const widget of this.widgets || []) {
                const widgetY = widget.last_y;
                if (widgetY === undefined || widgetY === null) continue;

                // Draw colored borders around text widgets
                if (widget.borderColor) {
                    const widgetHeight = Math.max(20, (widget.computedHeight || 40) - 12);
                    const widgetX = 6;
                    const widgetWidth = this.size[0] - 12;
                    ctx.save();
                    ctx.strokeStyle = widget.borderColor;
                    ctx.lineWidth = 3;
                    ctx.strokeRect(widgetX, widgetY + 6, widgetWidth, widgetHeight);
                    ctx.restore();
                }

            }
        };
    }
});

/**
 * Refresh the single prompt load dropdown and select the given name.
 */
async function refreshAndSelectSingle(node, name) {
    const loadWidget = node.widgets.find(w => w.name === "load_prompt");
    if (loadWidget) {
        const result = await PromptDrafterAPI.listSinglePrompts();
        if (result.success) {
            loadWidget.options.values = ["", ...result.prompts];
            loadWidget.value = name;
            app.graph.setDirtyCanvas(true, true);
        }
    }
}

// ============================================================================
// Node Registration: Wildcard Node
// ============================================================================

app.registerExtension({
    name: "PromptDrafter.Wildcard",
    
    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== "Wildcard" && nodeData.name !== "Wildcard_PromptDrafter") return;
        
        // Override node display name
        nodeData.display_name = "Wildcards - PromptDrafter";
        if (nodeType.prototype) {
            nodeType.prototype.title = "Wildcards - PromptDrafter";
        }
        
        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function() {
            if (onNodeCreated) {
                onNodeCreated.apply(this, arguments);
            }
            
            const node = this;
            
            // Find widgets
            const valuesWidget = node.widgets.find(w => w.name === "wildcard_values");
            const modeWidget = node.widgets.find(w => w.name === "output_mode");
            const fixedIndexWidget = node.widgets.find(w => w.name === "fixed_index");
            const nameWidget = node.widgets.find(w => w.name === "wildcard_name");
            const loadWidget = node.widgets.find(w => w.name === "load_wildcard");
            
            // Set border color (purple)
            if (valuesWidget) valuesWidget.borderColor = COLORS.border.wildcard;
            
            // Update fixed_index visibility based on mode
            const updateFixedIndexVisibility = () => {
                if (fixedIndexWidget && modeWidget) {
                    fixedIndexWidget.disabled = modeWidget.value !== "fixed";
                }
            };
            
            // Update fixed_index max based on value count
            const updateFixedIndexRange = async () => {
                if (fixedIndexWidget && valuesWidget) {
                    const result = await PromptDrafterAPI.getWildcardCount(valuesWidget.value);
                    if (result.success && result.count > 0) {
                        fixedIndexWidget.options.max = result.count - 1;
                        if (fixedIndexWidget.value >= result.count) {
                            fixedIndexWidget.value = result.count - 1;
                        }
                    }
                }
            };
            
            // Mode change handler
            if (modeWidget) {
                const originalCallback = modeWidget.callback;
                modeWidget.callback = (value) => {
                    if (originalCallback) originalCallback(value);
                    updateFixedIndexVisibility();
                };
            }
            
            // Values change handler
            if (valuesWidget) {
                const originalCallback = valuesWidget.callback;
                valuesWidget.callback = (value) => {
                    if (originalCallback) originalCallback(value);
                    updateFixedIndexRange();
                };
            }
            
            // Guard to prevent name callback firing during programmatic load
            let suppressNameCallback = false;

            // Shared save logic for Wildcard node
            const performWildcardSave = async (force) => {
                const name = nameWidget ? nameWidget.value.trim() : "";
                if (!name) {
                    showNotification("Please enter a name to save the wildcards");
                    return;
                }
                const rawText = valuesWidget ? valuesWidget.value : "";
                const result = await PromptDrafterAPI.saveWildcard(name, rawText, force);
                if (result.success) {
                    await refreshAndSelectWildcard(node, name);
                    flashButton(saveBtn, "Saved!", "Save Wildcards");
                } else if (result.already_exists) {
                    showConfirmDialog(
                        `A wildcard named "${name}" already exists. Overwrite it?`,
                        async () => {
                            // Overwrite confirmed
                            const forceResult = await PromptDrafterAPI.saveWildcard(name, rawText, true);
                            if (forceResult.success) {
                                await refreshAndSelectWildcard(node, name);
                                flashButton(saveBtn, "Saved!", "Save Wildcards");
                            }
                        },
                        () => {
                            // User cancelled — clear the name field to avoid confusion
                            suppressNameCallback = true;
                            if (nameWidget) nameWidget.value = "";
                            suppressNameCallback = false;
                            flashButton(saveBtn, "Not Saved", "Save Wildcards");
                        }
                    );
                }
            };

            // Add Save button
            const saveBtn = node.addWidget("button", "save_wildcard_btn", "Save Wildcards", async () => {
                const name = nameWidget ? nameWidget.value.trim() : "";
                const alreadyLoaded = loadWidget && loadWidget.value && loadWidget.value === name;
                await performWildcardSave(alreadyLoaded);
            });
            if (saveBtn) {
                saveBtn.label = "Save Wildcards";
            }

            // When the name field is changed, reset the dropdown and trigger save
            if (nameWidget) {
                const originalNameCallback = nameWidget.callback;
                nameWidget.callback = async (value) => {
                    if (suppressNameCallback) return;
                    if (originalNameCallback) originalNameCallback(value);
                    // Reset dropdown first to reflect unsaved state
                    if (loadWidget) {
                        loadWidget.value = "";
                        app.graph.setDirtyCanvas(true, true);
                    }
                    // Entering a name implies intent to save — always check for overwrite
                    await performWildcardSave(false);
                };
            }

            // Handle load dropdown change
            if (loadWidget) {
                const originalCallback = loadWidget.callback;
                loadWidget.callback = async (value) => {
                    if (originalCallback) originalCallback(value);
                    
                    if (value) {
                        const result = await PromptDrafterAPI.loadWildcard(value);
                        if (result.success && result.data) {
                            if (valuesWidget) valuesWidget.value = result.data.raw_text || "";
                            // Suppress name callback so loading doesn't trigger a save
                            suppressNameCallback = true;
                            if (nameWidget) nameWidget.value = result.data.name || value;
                            suppressNameCallback = false;
                            
                            updateFixedIndexRange();
                        }
                    }
                };
            }
            
            // Initial setup
            updateFixedIndexVisibility();
            setTimeout(updateFixedIndexRange, 100);
        };
        
        // Custom drawing for colored border (Wildcard)
        const onDrawForeground = nodeType.prototype.onDrawForeground;
        nodeType.prototype.onDrawForeground = function(ctx) {
            if (onDrawForeground) {
                onDrawForeground.apply(this, arguments);
            }
            
            // Don't draw outlines if node is collapsed
            if (this.collapsed) return;
            
            for (const widget of this.widgets || []) {
                const widgetY = widget.last_y;
                if (widgetY === undefined || widgetY === null) continue;

                // Draw colored borders around text widgets
                if (widget.borderColor) {
                    const widgetHeight = Math.max(20, (widget.computedHeight || 40) - 12);
                    const widgetX = 6;
                    const widgetWidth = this.size[0] - 12;
                    ctx.save();
                    ctx.strokeStyle = widget.borderColor;
                    ctx.lineWidth = 3;
                    ctx.strokeRect(widgetX, widgetY + 6, widgetWidth, widgetHeight);
                    ctx.restore();
                }

                // Draw coloured label text over button widgets when flashTextColor is set
                if (widget.flashTextColor && widget.label && widget.type === "button") {
                    const btnH = LiteGraph.NODE_WIDGET_HEIGHT || 20;
                    ctx.save();
                    ctx.fillStyle = widget.flashTextColor;
                    ctx.font = `${LiteGraph.NODE_SUBTEXT_SIZE || 12}px Arial`;
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.fillText(widget.label, this.size[0] * 0.5, widgetY + btnH * 0.5);
                    ctx.restore();
                }
            }
        };
    }
});

/**
 * Refresh the wildcard load dropdown and select the given name.
 */
async function refreshAndSelectWildcard(node, name) {
    const loadWidget = node.widgets.find(w => w.name === "load_wildcard");
    if (loadWidget) {
        const result = await PromptDrafterAPI.listWildcards();
        if (result.success) {
            loadWidget.options.values = ["", ...result.wildcards];
            loadWidget.value = name;
            app.graph.setDirtyCanvas(true, true);
        }
    }
}

// ============================================================================
// Node Registration: Prompt Combiner
// ============================================================================

const MAX_COMBINER_INPUTS = 25;

app.registerExtension({
    name: "PromptDrafter.PromptCombiner",
    
    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== "PromptCombiner" && nodeData.name !== "Combiner_PromptDrafter") return;
        
        // Override node display name
        nodeData.display_name = "String Combiner - PromptDrafter";
        if (nodeType.prototype) {
            nodeType.prototype.title = "String Combiner - PromptDrafter";
        }

        /**
         * Reconcile string_N input slots to exactly match `count`.
         *
         * - Removes (back-to-front) any string_N slot where N > count.
         *   LiteGraph's removeInput also cleans up the attached link, which is
         *   the correct behaviour — a slot that no longer exists should not
         *   remain connected.
         * - Adds any string_N slot missing for N in [1..count].
         *
         * Do NOT call this during workflow load (onNodeCreated fires before
         * LiteGraph has restored serialised links). Use onConfigure instead,
         * which fires after the graph is fully wired up.
         */
        function reconcileInputs(node, count) {
            if (!node.inputs) return;

            // --- 1. Remove excess slots back-to-front (keeps indices stable) ---
            for (let i = node.inputs.length - 1; i >= 0; i--) {
                const inp = node.inputs[i];
                if (!inp.name.match(/^string_(\d+)$/)) continue;
                const num = parseInt(inp.name.replace("string_", ""), 10);
                if (num > count) {
                    node.removeInput(i);   // also severs any attached link
                }
            }

            // --- 2. Add any missing slots for 1..count ---
            for (let n = 1; n <= count; n++) {
                const name = `string_${n}`;
                if (!node.inputs.some(inp => inp.name === name)) {
                    node.addInput(name, "STRING");
                }
            }

            node.setDirtyCanvas(true, true);
        }

        // ── onConfigure: fires after LiteGraph has fully restored the graph ──
        // This is the right place to reconcile on workflow load/reload, because
        // by the time onConfigure runs the serialised links are already in place.
        // onNodeCreated fires BEFORE links are restored, so we must NOT call
        // reconcileInputs there — doing so was the original cause of dropped
        // connections on reload.
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function(config) {
            onConfigure?.apply(this, arguments);
            const inputCountWidget = this.widgets?.find(w => w.name === "input_count");
            const count = inputCountWidget ? parseInt(inputCountWidget.value) : 2;
            reconcileInputs(this, count);
        };

        // ── onNodeCreated: fires when a brand-new node is placed ─────────────
        // We only wire up the widget callback here. We do NOT call
        // reconcileInputs immediately — the backend already declares all 25
        // optional slots, so the node starts with the right inputs from the
        // server schema. Calling reconcile here on a reload would run before
        // links are restored and would sever them.
        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function() {
            onNodeCreated?.apply(this, arguments);

            const node = this;
            const inputCountWidget = node.widgets?.find(w => w.name === "input_count");

            if (inputCountWidget) {
                const originalCallback = inputCountWidget.callback;
                inputCountWidget.callback = function(value) {
                    originalCallback?.call(this, value);
                    reconcileInputs(node, parseInt(value) || 2);
                };
            }
        };
    }
});

// ============================================================================
// Node Registration: Prompt De-Dupe
// ============================================================================

app.registerExtension({
    name: "PromptDrafter.PromptDeDupe",

    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== "PromptDeDupe" && nodeData.name !== "DeDupe_PromptDrafter") return;

        // Override node display name
        nodeData.display_name = "Prompt De-Dupe - PromptDrafter";
        if (nodeType.prototype) {
            nodeType.prototype.title = "Prompt De-Dupe - PromptDrafter";
        }

        // On workflow load / page refresh, sanitize prose_threshold widget value
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function(config) {
            onConfigure?.apply(this, arguments);
            const PROSE_THRESHOLD_DEFAULT = 4;
            const widget = this.widgets?.find(w => w.name === "prose_threshold");
            if (widget) {
                const v = parseInt(widget.value, 10);
                if (isNaN(v) || v < 1 || widget.value === "" || widget.value === null) {
                    widget.value = PROSE_THRESHOLD_DEFAULT;
                }
            }
        };

        // On node creation, add a read-only STRING preview widget
        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function() {
            onNodeCreated?.apply(this, arguments);
            // Create a proper STRING widget (same type as ComfyUI's built-in text preview nodes)
            this._dedupePreviewWidget = ComfyWidgets["STRING"](
                this,
                "dedupe_preview",
                ["STRING", { multiline: true }],
                app
            ).widget;
            const el = this._dedupePreviewWidget.inputEl;
            if (el) {
                el.readOnly = true;
                el.style.opacity = "0.8";
                el.style.fontSize = "11px";
                el.style.fontFamily = "monospace";
                el.style.border = "1px solid #555";
                el.placeholder = "(run workflow to preview output)";
            }
            // Don't serialize this widget's value into the workflow
            this._dedupePreviewWidget.serializeValue = async () => "";
        };

        // On execution, populate the preview widget with the cleaned output
        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function(message) {
            onExecuted?.apply(this, arguments);
            if (message?.text?.[0] !== undefined) {
                this._dedupePreviewWidget.value = message.text[0];
            }
        };
    }
});

// ============================================================================
// Node Registration: Dual Lora Prompt Drafter
// ============================================================================

/**
 * Refresh the dual-lora prompt load dropdown and select the given name.
 */
async function refreshAndSelectDualLora(node, name) {
    const loadWidget = node.widgets.find(w => w.name === "load_prompt");
    if (loadWidget) {
        const result = await PromptDrafterAPI.listDualLoraPrompts();
        if (result.success) {
            loadWidget.options.values = ["", ...result.prompts];
            loadWidget.value = name;
            app.graph.setDirtyCanvas(true, true);
        }
    }
}

app.registerExtension({
    name: "PromptDrafter.DualLoraPromptDrafter",

    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== "DualLoraPromptDrafter" && nodeData.name !== "DualLora_PromptDrafter") return;

        // Override node display name
        nodeData.display_name = "Dual Prompts - PromptDrafter + Loaded Loras";
        if (nodeType.prototype) {
            nodeType.prototype.title = "Dual Prompts - PromptDrafter + Loaded Loras";
        }

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function() {
            if (onNodeCreated) {
                onNodeCreated.apply(this, arguments);
            }

            const node = this;

            // Find text widgets
            const positiveWidget  = node.widgets.find(w => w.name === "positive_prompt");
            const negativeWidget  = node.widgets.find(w => w.name === "negative_prompt");
            const lorasWidget     = node.widgets.find(w => w.name === "lora_string");
            const pushLoraWidget  = node.widgets.find(w => w.name === "push_lora_on_load");
            const nameWidget      = node.widgets.find(w => w.name === "prompt_name");
            const loadWidget      = node.widgets.find(w => w.name === "load_prompt");

            // Set border colors for the two prompt fields only
            if (positiveWidget) positiveWidget.borderColor = COLORS.border.positive;
            if (negativeWidget)  negativeWidget.borderColor  = COLORS.border.negative;

            // Constrain lora_string widget to ~2 lines height
            if (lorasWidget) {
                const loraEl = lorasWidget.element || lorasWidget.inputEl;
                if (loraEl) {
                    const LORA_HEIGHT = 52;
                    loraEl.style.setProperty('--comfy-widget-min-height', String(LORA_HEIGHT));
                    loraEl.style.setProperty('--comfy-widget-max-height', String(LORA_HEIGHT));
                    loraEl.style.height    = `${LORA_HEIGHT}px`;
                    loraEl.style.minHeight = `${LORA_HEIGHT}px`;
                    loraEl.style.maxHeight = `${LORA_HEIGHT}px`;
                    loraEl.style.overflow  = 'auto';
                    lorasWidget.computedHeight = LORA_HEIGHT + 20;
                }

                // Spacer widget inserted immediately after lora_string to push the
                // boolean toggle down and prevent it overlapping the text field.
                const loraSpacer = node.addWidget("text", "lora_spacer_widget", "");
                loraSpacer.computedHeight = 28;
                loraSpacer.draw = () => {};
                loraSpacer.serializeValue = async () => "";
                if (loraSpacer.element) loraSpacer.element.style.display = 'none';
                const loraIdx = node.widgets.indexOf(lorasWidget);
                if (loraIdx >= 0) {
                    // Move the just-added spacer to sit right after lora_string
                    node.widgets.splice(node.widgets.length - 1, 1);
                    node.widgets.splice(loraIdx + 1, 0, loraSpacer);
                }
            }


            // ========== COLLAPSE/EXPAND STATE ==========
            node.positiveCollapsed = false;
            node.negativeCollapsed = false;
            node.positiveOriginalHeight = null;
            node.negativeOriginalHeight = null;
            const TOGGLE_BTN_SIZE   = 18;
            const TOGGLE_BTN_MARGIN = 8;
            node.positiveToggleBounds = null;
            node.negativeToggleBounds = null;

            const COLLAPSED_HEIGHT = 50;
            const BUFFER_VALUE     = 20;

            const applyWidgetHeight = (widget, collapsed) => {
                const el = widget.element || widget.inputEl;
                if (collapsed) {
                    if (el) {
                        el.style.setProperty('--comfy-widget-min-height', String(COLLAPSED_HEIGHT));
                        el.style.setProperty('--comfy-widget-max-height', String(COLLAPSED_HEIGHT));
                        el.style.height    = `${COLLAPSED_HEIGHT}px`;
                        el.style.minHeight = `${COLLAPSED_HEIGHT}px`;
                        el.style.maxHeight = `${COLLAPSED_HEIGHT}px`;
                        el.style.overflow  = 'hidden';
                        requestAnimationFrame(() => {
                            const actualH = el.offsetHeight;
                            widget._collapsedActualHeight = actualH + BUFFER_VALUE;
                            widget.computedHeight          = actualH + BUFFER_VALUE;
                            node.setDirtyCanvas(true, true);
                        });
                    }
                    widget._collapsedActualHeight = COLLAPSED_HEIGHT + BUFFER_VALUE;
                    widget.computedHeight          = COLLAPSED_HEIGHT + BUFFER_VALUE;
                } else {
                    if (el) {
                        el.style.removeProperty('--comfy-widget-min-height');
                        el.style.removeProperty('--comfy-widget-max-height');
                        el.style.height    = '';
                        el.style.minHeight = '';
                        el.style.maxHeight = '';
                        el.style.overflow  = '';
                    }
                    widget._collapsedActualHeight = null;
                    if (widget._naturalComputedHeight) {
                        widget.computedHeight = widget._naturalComputedHeight;
                    }
                }
            };

            node.togglePositiveCollapse = () => {
                if (!positiveWidget) return;
                if (!node.positiveCollapsed) {
                    positiveWidget._naturalComputedHeight = positiveWidget.computedHeight || 100;
                }
                node.positiveCollapsed = !node.positiveCollapsed;
                applyWidgetHeight(positiveWidget, node.positiveCollapsed);

                const addPosBtn  = node.widgets.find(w => w.name === "add_pos_wildcard_btn");
                const posSpacer  = node.widgets.find(w => w.name === "pos_spacer_widget");
                if (addPosBtn)  addPosBtn.hidden = node.positiveCollapsed;
                if (posSpacer)  posSpacer.computedHeight = node.positiveCollapsed ? 35 : 0;
                node.setDirtyCanvas(true, true);
            };

            node.toggleNegativeCollapse = () => {
                if (!negativeWidget) return;
                if (!node.negativeCollapsed) {
                    negativeWidget._naturalComputedHeight = negativeWidget.computedHeight || 100;
                }
                node.negativeCollapsed = !node.negativeCollapsed;
                applyWidgetHeight(negativeWidget, node.negativeCollapsed);

                const addNegBtn  = node.widgets.find(w => w.name === "add_neg_wildcard_btn");
                const negSpacer  = node.widgets.find(w => w.name === "neg_spacer_widget");
                if (addNegBtn)  addNegBtn.hidden = node.negativeCollapsed;
                if (negSpacer)  negSpacer.computedHeight = node.negativeCollapsed ? 35 : 0;
                node.setDirtyCanvas(true, true);
            };

            // Debounced wildcard port update
            const debouncedUpdatePorts = debounce(() => {
                const positiveText = positiveWidget ? positiveWidget.value : "";
                const negativeText = negativeWidget  ? negativeWidget.value  : "";
                updateWildcardPorts(node, [positiveText, negativeText]);
            }, 300);

            node.onTextChange = () => { debouncedUpdatePorts(); };

            if (positiveWidget) {
                const orig = positiveWidget.callback;
                positiveWidget.callback = (value) => {
                    if (orig) orig(value);
                    node.onTextChange();
                };
            }
            if (negativeWidget) {
                const orig = negativeWidget.callback;
                negativeWidget.callback = (value) => {
                    if (orig) orig(value);
                    node.onTextChange();
                };
            }

            // "Add Wildcard" button for positive prompt
            if (positiveWidget) {
                const positiveIndex = node.widgets.indexOf(positiveWidget);
                const addPosBtn = node.addWidget("button", "add_pos_wildcard_btn", "Add Wildcard to Prompt", () => {
                    if (positiveWidget) {
                        const nextWildcard = getNextWildcardPlaceholder(positiveWidget.value);
                        positiveWidget.value += (positiveWidget.value ? " " : "") + nextWildcard;
                        if (positiveWidget.callback) positiveWidget.callback(positiveWidget.value);
                        debouncedUpdatePorts();
                    }
                });
                if (addPosBtn) addPosBtn.label = "Add Wildcard to Prompt";
                if (positiveIndex >= 0) {
                    node.widgets.splice(node.widgets.length - 1, 1);
                    node.widgets.splice(positiveIndex + 1, 0, addPosBtn);
                }
                const posSpacer = node.addWidget("text", "pos_spacer_widget", "");
                posSpacer.computedHeight = 0;
                posSpacer.draw = () => {};
                if (posSpacer.element) posSpacer.element.style.display = 'none';
                if (positiveIndex >= 0) {
                    node.widgets.splice(node.widgets.length - 1, 1);
                    node.widgets.splice(positiveIndex + 2, 0, posSpacer);
                }
            }

            // "Add Wildcard" button for negative prompt
            if (negativeWidget) {
                const negativeIndex = node.widgets.indexOf(negativeWidget);
                const addNegBtn = node.addWidget("button", "add_neg_wildcard_btn", "Add Wildcard to Prompt", () => {
                    if (negativeWidget) {
                        const nextWildcard = getNextWildcardPlaceholder(negativeWidget.value);
                        negativeWidget.value += (negativeWidget.value ? " " : "") + nextWildcard;
                        if (negativeWidget.callback) negativeWidget.callback(negativeWidget.value);
                        debouncedUpdatePorts();
                    }
                });
                if (addNegBtn) addNegBtn.label = "Add Wildcard to Prompt";
                if (negativeIndex >= 0) {
                    node.widgets.splice(node.widgets.length - 1, 1);
                    node.widgets.splice(negativeIndex + 1, 0, addNegBtn);
                }
                const negSpacer = node.addWidget("text", "neg_spacer_widget", "");
                negSpacer.computedHeight = 0;
                negSpacer.draw = () => {};
                if (negSpacer.element) negSpacer.element.style.display = 'none';
                if (negativeIndex >= 0) {
                    node.widgets.splice(node.widgets.length - 1, 1);
                    node.widgets.splice(negativeIndex + 2, 0, negSpacer);
                }
            }

            // Guard to prevent name callback firing during programmatic load
            let suppressNameCallback = false;

            // Shared save logic
            const performDualLoraSave = async (force) => {
                const name = nameWidget ? nameWidget.value.trim() : "";
                if (!name) {
                    showNotification("Please enter a name to save the prompts");
                    return;
                }
                const positive    = positiveWidget ? positiveWidget.value : "";
                const negative    = negativeWidget  ? negativeWidget.value  : "";
                const loadedLoras = lorasWidget     ? lorasWidget.value     : "";
                const result = await PromptDrafterAPI.saveDualLoraPrompt(name, positive, negative, loadedLoras, force);
                if (result.success) {
                    await refreshAndSelectDualLora(node, name);
                    flashButton(saveBtn, "Saved!", "Save Prompts");
                } else if (result.already_exists) {
                    showConfirmDialog(
                        `A prompt named "${name}" already exists. Overwrite it?`,
                        async () => {
                            const forceResult = await PromptDrafterAPI.saveDualLoraPrompt(name, positive, negative, loadedLoras, true);
                            if (forceResult.success) {
                                await refreshAndSelectDualLora(node, name);
                                flashButton(saveBtn, "Saved!", "Save Prompts");
                            }
                        },
                        () => {
                            suppressNameCallback = true;
                            if (nameWidget) nameWidget.value = "";
                            suppressNameCallback = false;
                            flashButton(saveBtn, "Not Saved", "Save Prompts");
                        }
                    );
                }
            };

            // Save button
            const saveBtn = node.addWidget("button", "save_prompt_btn", "Save Prompts", async () => {
                const name = nameWidget ? nameWidget.value.trim() : "";
                const alreadyLoaded = loadWidget && loadWidget.value && loadWidget.value === name;
                await performDualLoraSave(alreadyLoaded);
            });
            if (saveBtn) saveBtn.label = "Save Prompts";

            // Name field change → reset dropdown + trigger save
            if (nameWidget) {
                const origNameCb = nameWidget.callback;
                nameWidget.callback = async (value) => {
                    if (suppressNameCallback) return;
                    if (origNameCb) origNameCb(value);
                    if (loadWidget) {
                        loadWidget.value = "";
                        app.graph.setDirtyCanvas(true, true);
                    }
                    await performDualLoraSave(false);
                };
            }

            // Load dropdown change
            if (loadWidget) {
                const origLoadCb = loadWidget.callback;
                loadWidget.callback = async (value) => {
                    if (origLoadCb) origLoadCb(value);
                    if (value) {
                        const result = await PromptDrafterAPI.loadDualLoraPrompt(value);
                        if (result.success && result.data) {
                            const newPositive   = result.data.positive     || "";
                            const newNegative   = result.data.negative     || "";
                            const newLoraString = result.data.loaded_loras || "";
                            if (positiveWidget) positiveWidget.value = newPositive;
                            if (negativeWidget)  negativeWidget.value  = newNegative;
                            if (lorasWidget)     lorasWidget.value     = newLoraString;
                            suppressNameCallback = true;
                            if (nameWidget) nameWidget.value = result.data.name || value;
                            suppressNameCallback = false;
                            debouncedUpdatePorts();

                            // Handle push_lora_on_load: if enabled and lora_string input is wired,
                            // push the loaded lora_string value to the upstream LoRA Manager.
                            const shouldPush = pushLoraWidget ? pushLoraWidget.value : false;
                            if (shouldPush && newLoraString) {
                                const loraInputSlot = node.inputs?.find(i => i.name === "lora_string");
                                if (loraInputSlot && loraInputSlot.link != null) {
                                    const link = app.graph.links[loraInputSlot.link];
                                    if (link) {
                                        const targetNode = app.graph.getNodeById(link.origin_id);
                                        if (targetNode) {
                                            // Try common LoRA Manager widget names
                                            const loraManagerWidget = targetNode.widgets?.find(
                                                w => w.name === "lora_stack_string" ||
                                                     w.name === "text" ||
                                                     w.name === "string"
                                            ) || targetNode.widgets?.[0];
                                            if (loraManagerWidget) {
                                                loraManagerWidget.value = newLoraString;
                                                if (typeof loraManagerWidget.callback === "function") {
                                                    loraManagerWidget.callback(newLoraString);
                                                }
                                                targetNode.setDirtyCanvas(true, true);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                };
            }

            // Initial port update
            setTimeout(debouncedUpdatePorts, 100);

            // ========== SYNC lora_string WIDGET ON EXECUTION ==========
            // When the upstream LoRA Manager pushes a value via wire during execution,
            // the Python node receives it and returns it as an output. We capture that
            // here so the widget reflects the live value and the user can save it.
            const originalOnExecuted = node.onExecuted;
            node.onExecuted = function(message) {
                if (originalOnExecuted) originalOnExecuted.call(this, message);
                // Python returns {"ui": {"lora_string": [value]}} so ComfyUI fires onExecuted
                // with message.lora_string = [value]. Update the widget to reflect the live
                // wired value so the user can save it.
                const liveLoraArr = message?.lora_string;
                if (lorasWidget && Array.isArray(liveLoraArr) && typeof liveLoraArr[0] === "string") {
                    lorasWidget.value = liveLoraArr[0];
                    // Also update the underlying DOM element so the displayed text matches
                    const loraEl = lorasWidget.inputEl || lorasWidget.element;
                    if (loraEl) loraEl.value = liveLoraArr[0];
                    node.setDirtyCanvas(true, true);
                }
            };

            // ========== COLLAPSE BUTTON CLICK HANDLER ==========
            const originalOnMouseDown = node.onMouseDown;
            node.onMouseDown = function(e, localPos, graphCanvas) {
                if (node.positiveToggleBounds) {
                    const b = node.positiveToggleBounds;
                    if (localPos[0] >= b.x && localPos[0] <= b.x + b.width &&
                        localPos[1] >= b.y && localPos[1] <= b.y + b.height) {
                        node.togglePositiveCollapse();
                        return true;
                    }
                }
                if (node.negativeToggleBounds) {
                    const b = node.negativeToggleBounds;
                    if (localPos[0] >= b.x && localPos[0] <= b.x + b.width &&
                        localPos[1] >= b.y && localPos[1] <= b.y + b.height) {
                        node.toggleNegativeCollapse();
                        return true;
                    }
                }
                if (originalOnMouseDown) {
                    return originalOnMouseDown.call(this, e, localPos, graphCanvas);
                }
            };
        };

        // Custom drawing: colored borders + collapse/expand buttons (same as DualPromptDrafter)
        const onDrawForeground = nodeType.prototype.onDrawForeground;
        nodeType.prototype.onDrawForeground = function(ctx) {
            if (onDrawForeground) {
                onDrawForeground.apply(this, arguments);
            }
            if (this.collapsed) return;

            const posW = this.widgets ? this.widgets.find(w => w.name === "positive_prompt") : null;
            const negW = this.widgets ? this.widgets.find(w => w.name === "negative_prompt")  : null;
            if (posW && this.positiveCollapsed && posW._collapsedActualHeight) {
                posW.computedHeight = posW._collapsedActualHeight;
            }
            if (negW && this.negativeCollapsed && negW._collapsedActualHeight) {
                negW.computedHeight = negW._collapsedActualHeight;
            }

            const TOGGLE_BTN_SIZE        = 20;
            const TOGGLE_BTN_RIGHT_OFFSET = 28;

            for (const widget of this.widgets || []) {
                const widgetY = widget.last_y;
                if (widgetY === undefined || widgetY === null) continue;
                if (!widget.borderColor) continue;

                const widgetHeight = Math.max(20, (widget.computedHeight || 40) - 12);
                const widgetX      = 6;
                const widgetWidth  = this.size[0] - 12;

                // Colored border
                ctx.save();
                ctx.strokeStyle = widget.borderColor;
                ctx.lineWidth   = 3;
                ctx.strokeRect(widgetX, widgetY + 6, widgetWidth, widgetHeight);
                ctx.restore();

                // Collapse/expand toggle button
                const borderTopY = widgetY + 6;
                const btnX = widgetX + widgetWidth - TOGGLE_BTN_RIGHT_OFFSET;
                const btnY = borderTopY - TOGGLE_BTN_SIZE / 2;

                const isPositive  = widget.name === "positive_prompt";
                const isCollapsed = isPositive ? this.positiveCollapsed : this.negativeCollapsed;

                const bounds = { x: btnX, y: btnY, width: TOGGLE_BTN_SIZE, height: TOGGLE_BTN_SIZE };
                if (isPositive) {
                    this.positiveToggleBounds = bounds;
                } else {
                    this.negativeToggleBounds = bounds;
                }

                ctx.save();
                ctx.fillStyle = "#1a1a1a";
                ctx.beginPath();
                ctx.roundRect(btnX, btnY, TOGGLE_BTN_SIZE, TOGGLE_BTN_SIZE, 4);
                ctx.fill();

                ctx.strokeStyle = widget.borderColor;
                ctx.lineWidth   = 2;
                ctx.stroke();

                ctx.fillStyle = "#ffffff";
                const cx = btnX + TOGGLE_BTN_SIZE / 2;
                const cy = btnY + TOGGLE_BTN_SIZE / 2;

                ctx.beginPath();
                if (isCollapsed) {
                    ctx.moveTo(cx - 3, cy - 5);
                    ctx.lineTo(cx + 4, cy);
                    ctx.lineTo(cx - 3, cy + 5);
                } else {
                    ctx.moveTo(cx - 5, cy - 3);
                    ctx.lineTo(cx + 5, cy - 3);
                    ctx.lineTo(cx, cy + 4);
                }
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
        };
    }
});
// ============================================================================
// Public API — for use by Scene Queue and other external packs
// ============================================================================

/**
 * PromptDrafter.loadPresetIntoNode(node, presetData)
 *
 * Programmatically loads a preset into a PromptDrafter node, exactly as if
 * the user had selected it from the load dropdown. Handles all widget updates
 * and LoRA push logic internally.
 *
 * @param {LGraphNode} node       - The target PromptDrafter node instance
 * @param {object}     presetData - Parsed preset JSON. Fields used:
 *   For Dual_PromptDrafter:     { positive, negative }
 *   For DualLora_PromptDrafter: { positive, negative, loaded_loras }
 *   For Single_PromptDrafter:   { prompt }
 *
 * This is the ONLY function external packs should call to load a preset.
 * Do not set PromptDrafter widget values directly.
 */
window.PromptDrafter = window.PromptDrafter || {};

window.PromptDrafter.loadPresetIntoNode = function(node, presetData) {
    if (!node || !presetData) return;

    const type = node.type;

    if (type === "Dual_PromptDrafter" || type === "DualPromptDrafter") {
        // --- Dual Prompts node ---
        const positiveWidget = node.widgets?.find(w => w.name === "positive_prompt");
        const negativeWidget  = node.widgets?.find(w => w.name === "negative_prompt");

        if (positiveWidget) {
            positiveWidget.value = presetData.positive || "";
            if (typeof positiveWidget.callback === "function") positiveWidget.callback(positiveWidget.value);
        }
        if (negativeWidget) {
            negativeWidget.value = presetData.negative || "";
            if (typeof negativeWidget.callback === "function") negativeWidget.callback(negativeWidget.value);
        }
        node.setDirtyCanvas(true, true);

    } else if (type === "DualLora_PromptDrafter" || type === "DualLoraPromptDrafter") {
        // --- Dual Prompts + Loaded Loras node ---
        const positiveWidget  = node.widgets?.find(w => w.name === "positive_prompt");
        const negativeWidget  = node.widgets?.find(w => w.name === "negative_prompt");
        const lorasWidget     = node.widgets?.find(w => w.name === "lora_string");
        const pushLoraWidget  = node.widgets?.find(w => w.name === "push_lora_on_load");

        const newPositive   = presetData.positive     || "";
        const newNegative   = presetData.negative     || "";
        const newLoraString = presetData.loaded_loras || "";

        if (positiveWidget) {
            positiveWidget.value = newPositive;
            if (typeof positiveWidget.callback === "function") positiveWidget.callback(newPositive);
        }
        if (negativeWidget) {
            negativeWidget.value = newNegative;
            if (typeof negativeWidget.callback === "function") negativeWidget.callback(newNegative);
        }
        if (lorasWidget) {
            lorasWidget.value = newLoraString;
            if (typeof lorasWidget.callback === "function") lorasWidget.callback(newLoraString);
        }
        node.setDirtyCanvas(true, true);

        // LoRA push — only when push_lora_on_load is true AND lora_string is wired
        const shouldPush = pushLoraWidget ? pushLoraWidget.value : false;
        if (shouldPush && newLoraString) {
            const loraInputSlot = node.inputs?.find(i => i.name === "lora_string");
            if (loraInputSlot && loraInputSlot.link != null) {
                const link = app.graph.links[loraInputSlot.link];
                if (link) {
                    const targetNode = app.graph.getNodeById(link.origin_id);
                    if (targetNode) {
                        const loraManagerWidget = _findLoraWidget(targetNode);
                        if (loraManagerWidget) {
                            loraManagerWidget.value = newLoraString;
                            if (typeof loraManagerWidget.callback === "function") {
                                loraManagerWidget.callback(newLoraString);
                            }
                            targetNode.setDirtyCanvas(true, true);
                        }
                    }
                }
            }
        }

    } else if (type === "Single_PromptDrafter" || type === "SinglePromptDrafter") {
        // --- Single Prompt node ---
        const promptWidget = node.widgets?.find(w => w.name === "prompt");
        if (promptWidget) {
            promptWidget.value = presetData.prompt || "";
            if (typeof promptWidget.callback === "function") promptWidget.callback(promptWidget.value);
        }
        node.setDirtyCanvas(true, true);

    } else {
        console.warn("[PromptDrafter] loadPresetIntoNode: unrecognised node type:", type);
    }
};

/**
 * Internal helper — finds the LoRA text widget on an upstream LoRA Manager node.
 * Not part of the public API. Uses name-based heuristics, no hardcoded widget names.
 */
function _findLoraWidget(node) {
    if (!node.widgets || node.widgets.length === 0) return null;

    const textWidgets = node.widgets.filter(w =>
        w.type === "customtext" ||
        w.type === "text" ||
        (w.element && w.element.tagName === "TEXTAREA") ||
        (w.inputEl && w.inputEl.tagName === "TEXTAREA")
    );
    if (textWidgets.length === 0) return null;
    if (textWidgets.length === 1) return textWidgets[0];

    const loraNameMatch = textWidgets.find(w => w.name?.toLowerCase().includes("lora"));
    if (loraNameMatch) return loraNameMatch;

    const genericMatch = textWidgets.find(w => {
        const n = w.name?.toLowerCase() ?? "";
        return n.includes("text") || n.includes("input") || n.includes("list") || n.includes("prompt");
    });
    if (genericMatch) return genericMatch;

    const contentMatch = textWidgets.find(w => String(w.value ?? "").includes("<lora:"));
    if (contentMatch) return contentMatch;

    return textWidgets[0];
}

console.log("[PromptDrafter] Frontend loaded");
