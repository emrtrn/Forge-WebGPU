export function installAssetEditorStyle(doc: Document): void {
  if (doc.getElementById("forge-asset-editor-style")) return;
  const style = doc.createElement("style"); style.id = "forge-asset-editor-style";
  style.textContent = `
.asset-editor-overlay{position:fixed;inset:0;z-index:1000;background:#0009;display:flex;align-items:center;justify-content:center;color:var(--forge-text);font:13px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif}
.asset-editor-window{width:94vw;height:90vh;display:flex;flex-direction:column;background:var(--forge-bg-1);border:1px solid var(--forge-border-strong);box-shadow:0 16px 70px #000b;min-width:700px}
.asset-editor-header,.asset-editor-toolbar{display:flex;gap:8px;align-items:center;padding:8px 12px;background:var(--forge-bg-3);border-bottom:1px solid var(--forge-border)}
.asset-editor-title{flex:1}.asset-editor-body{display:flex;flex:1;min-height:0;overflow:hidden}.asset-editor-preview{flex:1;min-width:0;position:relative;overflow:hidden;background:#191b1f;touch-action:none}
.asset-editor-preview:empty:before{content:'Asset data';position:absolute;inset:45% 10%;text-align:center;color:#777}
.asset-editor-fields{width:440px;max-width:48%;overflow:auto;padding:10px;background:var(--forge-bg-2);position:relative}.asset-editor-window.is-data .asset-editor-fields{width:100%;max-width:none;flex:1}.asset-editor-window.is-data .asset-editor-preview{display:none}
.asset-editor-status{min-height:22px;padding:6px 12px;border-top:1px solid #41444a;white-space:pre-wrap;overflow:auto;max-height:90px}
.model-animation-bar{position:absolute;inset:auto 0 0;z-index:1;display:grid;gap:6px;padding:8px 12px;background:var(--forge-bg-3);border-top:1px solid var(--forge-border)}
.model-animation-bar [hidden],.model-animation-bar[hidden]{display:none}
.model-animation-main,.model-animation-marker-inspector,.model-animation-marker-inspector label{display:flex;align-items:center;gap:8px}
.model-animation-marker-inspector{flex-wrap:wrap}
.model-animation-bar select,.model-animation-marker-inspector input{max-width:100%;padding:3px 5px;font:inherit;color:inherit;background:var(--forge-bg-2);border:1px solid var(--forge-border-strong)}
.model-animation-bar select{max-width:35%}.model-animation-marker-inspector input[type=number]{width:75px}
.model-animation-timeline{flex:1;min-width:40px;display:grid}.model-animation-timeline input{width:100%;margin:0}
.model-animation-bar output{font-variant-numeric:tabular-nums;white-space:nowrap}
.model-animation-marker-track{position:relative;height:16px;margin:0 8px}
.model-animation-marker{position:absolute;top:2px;width:10px;height:12px;padding:0;transform:translateX(-50%);border:1px solid #bd9458;border-radius:2px;background:#bd9458;cursor:pointer}
.model-animation-marker[aria-pressed=true]{background:#ffe3a5;border-color:#ffe3a5}
.model-animation-marker:focus-visible{outline:2px solid #fff;z-index:1}
.tree-preview{display:flex;height:100%; flex-direction:column}.tree-preview-surface{position:relative;flex:1;min-height:0;overflow:hidden}.tree-preview-bar{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:8px 12px;background:var(--forge-bg-3);border-top:1px solid var(--forge-border)}.tree-preview-bar label{display:flex;align-items:center;gap:6px}.tree-preview-bar[hidden],.tree-preview-bar label[hidden]{display:none}.tree-preview-bar input[type=range]{width:90px}.preview-labels{position:absolute;inset:0;pointer-events:none;overflow:hidden}.preview-labels span{position:absolute;left:0;top:0;white-space:nowrap;font-size:11px;padding:1px 6px;border-radius:3px;background:#0008;color:#e8e8e8}.tree-preview-bar output{font-variant-numeric:tabular-nums}
.tree-preview-bar select{font:inherit;background:var(--forge-bg-2);color:inherit;border:1px solid var(--forge-border-strong);padding:3px 5px;border-radius:3px}
.asset-editor-body:has(.tree-preview) .asset-editor-fields{order:-1;resize:horizontal;min-width:240px;width:340px;border-right:1px solid var(--forge-border)}
.asset-editor-confirm{position:absolute;inset:0;background:#000a;display:flex;align-items:center;justify-content:center;z-index:20}.asset-editor-confirm>div{background:#292c32;padding:24px;border:1px solid #555;display:flex;gap:10px;align-items:center}
.asset-editor-fields button{margin:3px}.asset-component-node{display:block;width:100%;text-align:left;border:0;background:#30333a;color:inherit;padding:6px}.asset-class-tools{position:relative}
.family-sheet-card{border:1px solid var(--forge-border);border-left:4px solid #777;padding:6px 8px;margin:8px 0;background:var(--forge-bg-1)}.family-sheet-card.is-selected{outline:1px solid var(--forge-border-strong)}.family-sheet-card[data-state=approved]{border-left-color:#4f9d5a}.family-sheet-card[data-state=rejected]{border-left-color:#b5473f}.family-sheet-card[data-state=changed]{border-left-color:#d0a93a}.family-sheet-state{display:block;padding:4px 0;font-size:11px;opacity:.85}.family-sheet-card input{width:100%;box-sizing:border-box;font:inherit;background:var(--forge-bg-2);color:inherit;border:1px solid var(--forge-border);padding:3px 6px}
.asset-related{padding:10px 0}.asset-related-note{margin:6px 0;padding:6px 8px;background:#5a4a1e;border-left:3px solid #d0a93a}.asset-related summary{cursor:pointer;padding:4px 0}.asset-related .asset-component-node:disabled{opacity:.6}
.asset-table-choices{display:flex;gap:6px;flex-wrap:wrap}.asset-grid .asset-table-choices{margin:6px 0}
.asset-grid .asset-table-choices input,.asset-grid .asset-table-choices select{font:inherit;color:inherit;background:var(--forge-bg-1);border:1px solid var(--forge-border);padding:4px 6px}
.asset-table-head,.asset-table-row{display:grid;grid-template-columns:var(--asset-columns);align-items:center;gap:0}
.asset-table-head{position:sticky;top:0;z-index:1;padding:4px 0 4px 4px;background:var(--forge-bg-3);min-width:var(--asset-min-width)}
.asset-table-head button{text-align:left;white-space:normal}
.asset-table-viewport{height:360px;overflow:auto;position:relative}.asset-table-canvas{position:relative;min-width:var(--asset-min-width)}
.asset-table-row{position:absolute;left:0;right:0;height:72px;border-bottom:1px solid var(--forge-border)}
.asset-table-cell{min-width:0;display:flex;align-items:center}.asset-table-cell>.details-body{min-width:0;flex:1}
.asset-table-cell[data-changed=true]{background:#5a4a1e;box-shadow:inset 3px 0 #d0a93a}
.asset-table-row .detail-row{padding:3px;grid-template-columns:minmax(0,1fr)}
.asset-table-row .detail-row>span:first-child:not(.ref-control){position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.forge-kit .asset-table-row .detail-vector{padding:3px;grid-template-columns:minmax(0,1fr)}
.asset-table-row .detail-vector-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.forge-kit .asset-table-row .vector-fields{gap:3px}.forge-kit .asset-table-row .axis-field .axis-tag{flex-basis:11px;font-size:9px}
.forge-kit .asset-table-row .axis-field input{padding:0 2px 0 4px;font-size:12px;font-variant-numeric:tabular-nums;appearance:textfield;-moz-appearance:textfield}
.asset-table-row .axis-field input::-webkit-inner-spin-button,.asset-table-row .axis-field input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
.asset-table-actions{display:flex;align-items:center}.asset-table-details{border-top:1px solid var(--forge-border);margin-top:12px}
`;
  doc.head.append(style);
}
