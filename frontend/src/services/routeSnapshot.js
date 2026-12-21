const snapshotRoots = new WeakMap();
const copiedStyles = new WeakMap();
const freezeMotion = "* { animation: none !important; transition: none !important; pointer-events: none !important; } *::before, *::after { animation: none !important; transition: none !important; }";

function snapshotStyleSheets() {
  const styles = [];
  for (const sheet of document.styleSheets) {
    try {
      const revision = sheet.ownerNode?.textContent;
      let cached = copiedStyles.get(sheet);
      if (!cached || cached.revision !== revision) {
        // Imported web fonts already belong to the document; the snapshot
        // inherits its font and design variables from the host.
        const css = [...sheet.cssRules].filter((rule) => rule.type !== CSSRule.IMPORT_RULE)
          .map((rule) => rule.cssText).join("\n");
        cached = { revision, css };
        copiedStyles.set(sheet, cached);
      }
      styles.push(cached);
    } catch {
      // Cross-origin stylesheets cannot be read. Their inherited styles
      // remain available through the host.
    }
  }
  return styles;
}

export function mountRouteSnapshot(cover, snapshot) {
  let root = snapshotRoots.get(cover);
  if (!root) {
    root = cover.attachShadow({ mode: "closed" });
    snapshotRoots.set(cover, root);
  }
  // An isolated visual prevents duplicate IDs and query selectors from
  // interfering with the live page while the two screens overlap.
  const styles = snapshotStyleSheets();
  if ("adoptedStyleSheets" in root && typeof CSSStyleSheet.prototype.replaceSync === "function") {
    const sheets = styles.map((style) => {
      if (!style.sheet) {
        style.sheet = new CSSStyleSheet();
        style.sheet.replaceSync(style.css);
      }
      return style.sheet;
    });
    root.adoptedStyleSheets = sheets;
    const freeze = document.createElement("style");
    freeze.textContent = freezeMotion;
    root.replaceChildren(freeze, snapshot);
  } else {
    const style = document.createElement("style");
    style.textContent = styles.map((entry) => entry.css).join("\n") + "\n" + freezeMotion;
    root.replaceChildren(style, snapshot);
  }
}

export function clearRouteSnapshot(cover) {
  snapshotRoots.get(cover)?.replaceChildren();
}

// Copy the rendered content, not its React components. The previous page is
// unmounted normally, so its reads, guards and effects retain their lifetime.
export function captureRouteSnapshot(content, viewport) {
  if (!content || !viewport) return null;
  const bounds = content.getBoundingClientRect();
  const frame = viewport.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return null;

  const snapshot = content.cloneNode(true);
  for (const element of snapshot.querySelectorAll("*")) {
    element.removeAttribute("autofocus");
    if (element.matches("input, select, textarea, button")) {
      element.removeAttribute("name");
      element.removeAttribute("form");
    }
    for (const attribute of [...element.attributes]) {
      if (attribute.name.startsWith("on")) element.removeAttribute(attribute.name);
    }
  }
  snapshot.querySelectorAll("script, style, link, iframe, audio, video, object, embed").forEach((node) => node.remove());

  // Preserve text/select state and responsive image choices from the visible page.
  const originalFields = content.querySelectorAll("input, select, textarea");
  snapshot.querySelectorAll("input, select, textarea").forEach((field, index) => {
    const original = originalFields[index];
    if (original?.type === "file") return;
    if (original) {
      field.value = original.value;
      if (field.type === "checkbox" || field.type === "radio") field.checked = original.checked;
    }
  });
  const originals = content.querySelectorAll("img");
  snapshot.querySelectorAll("img").forEach((img, index) => {
    const original = originals[index];
    if (original?.complete && original.naturalWidth && original.currentSrc) {
      img.removeAttribute("srcset");
      img.removeAttribute("sizes");
      img.src = original.currentSrc;
    } else {
      img.removeAttribute("src");
      img.removeAttribute("srcset");
      img.style.visibility = "hidden";
    }
  });

  Object.assign(snapshot.style, {
    position: "absolute",
    top: `${bounds.top - frame.top}px`,
    left: `${bounds.left - frame.left}px`,
    width: `${bounds.width}px`,
    transform: "none",
    transition: "none",
  });
  return snapshot;
}
