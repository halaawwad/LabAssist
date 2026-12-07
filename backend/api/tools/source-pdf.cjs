exports.readPdf = async (bytes, options = {}) => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    disableFontFace: true,
  });
  try {
    const doc = await task.promise,
      pages = [],
      layout = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i),
        text = await page.getTextContent();
      pages.push(text.items.map((x) => (x.str || "") + (x.hasEOL ? "\n" : " ")).join(""));
      if (options.layout) {
        const viewport = page.getViewport({ scale: 1 });
        layout.push({
          page: i,
          width: viewport.width,
          height: viewport.height,
          textItems: text.items
            .filter((x) => typeof x.str === "string")
            .map((x) => {
              const [a, b, c, d, e, f] = x.transform;
              const sx = Math.hypot(a, b) || 1,
                sy = Math.hypot(c, d) || 1;
              const dx = [(a / sx) * x.width, (b / sx) * x.width];
              const dy = [(c / sy) * x.height, (d / sy) * x.height];
              const corners = [
                [e, f],
                [e + dx[0], f + dx[1]],
                [e + dy[0], f + dy[1]],
                [e + dx[0] + dy[0], f + dx[1] + dy[1]],
              ].map(([px, py]) => viewport.convertToViewportPoint(px, py));
              const xs = corners.map((p) => p[0]),
                ys = corners.map((p) => p[1]);
              return {
                text: x.str,
                x: Math.min(...xs),
                y: viewport.height - Math.max(...ys),
                width: Math.max(...xs) - Math.min(...xs),
                height: Math.max(...ys) - Math.min(...ys),
              };
            }),
        });
      }
      page.cleanup();
    }
    return {
      pages,
      text: pages.map((p, i) => "[Page " + (i + 1) + "] " + p).join("\n"),
      ...(options.layout ? { layout } : {}),
    };
  } finally {
    await task.destroy?.();
  }
};
