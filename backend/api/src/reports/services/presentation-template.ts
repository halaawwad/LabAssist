import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main",
  P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const keep = (path: string) =>
  path === "[Content_Types].xml" ||
  path === "_rels/.rels" ||
  /^ppt\/(presentation\.xml|_rels\/presentation\.xml.rels|slides\/(slide\d+\.xml|_rels\/slide\d+\.xml.rels)|slideLayouts\/(slideLayout\d+\.xml|_rels\/slideLayout\d+\.xml.rels)|slideMasters\/(slideMaster\d+\.xml|_rels\/slideMaster\d+\.xml.rels)|theme\/theme\d+\.xml)$/.test(
    path,
  );
const nodes = (root: any) => Array.from(root.getElementsByTagName("*")) as any[];
function targetPart(part: string, target: string) {
  const result: string[] = [];
  const relative = part === "_rels/.rels" ? "" : part.replace(/_rels\/([^/]+)\.rels$/, "$1");
  for (const segment of (target.startsWith("/")
    ? target.slice(1)
    : relative.slice(0, relative.lastIndexOf("/") + 1) + target
  ).split("/")) {
    if (segment === "..") result.pop();
    else if (segment && segment !== ".") result.push(segment);
  }
  return result.join("/");
}
/** Preserve source slide/master/layout/theme XML. Only content and non-design parts are removed.
 * The original package is NEVER returned: pictures, text, notes, metadata, external links and embeds are excluded. */
export function completedTemplate(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > 100000000) throw Error("Template too large or empty");
  let expanded = 0;
  const files = unzipSync(bytes, {
    filter: (file) => {
      expanded += file.originalSize;
      if (expanded > 300000000) throw Error("Expanded template too large");
      return keep(file.name);
    },
  });
  if (
    !files["ppt/presentation.xml"] ||
    !Object.keys(files).some((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
  )
    throw Error("No template slides");
  const output: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(files)) {
    const text = strFromU8(data);
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error("Unsupported XML declarations");
    const errors: string[] = [];
    const doc = new DOMParser({
      errorHandler: {
        warning: () => undefined,
        error: (m) => errors.push(m),
        fatalError: (m) => errors.push(m),
      },
    }).parseFromString(text, "application/xml");
    if (errors.length) throw Error("Invalid template XML");
    // Mark actual writing areas before emptying text. Empty decorative shape text bodies remain decoration.
    for (const shape of nodes(doc).filter((n) => n.namespaceURI === P && n.localName === "sp")) {
      const actual = Array.from(shape.getElementsByTagNameNS(A, "t")).some((n: any) =>
        n.textContent?.trim(),
      );
      const properties = shape.getElementsByTagNameNS(P, "cNvPr")[0];
      if (properties) properties.setAttribute("name", actual ? "Template text" : "Design shape");
    }
    for (const node of nodes(doc)) {
      const name = node.localName;
      if (node.namespaceURI === A && name === "t") {
        while (node.firstChild) node.removeChild(node.firstChild);
      }
      if (name === "cNvPr") {
        node.removeAttribute("descr");
        node.removeAttribute("title");
        if (node.getAttribute("name") !== "Template text")
          node.setAttribute("name", "Design shape");
      }
      if (
        [
          "pic",
          "blipFill",
          "notesMasterIdLst",
          "hlinkClick",
          "hlinkMouseOver",
          "extLst",
          "custDataLst",
        ].includes(name)
      )
        node.parentNode?.removeChild(node);
      if (
        name === "graphicFrame" &&
        node.getElementsByTagNameNS(
          "http://schemas.openxmlformats.org/drawingml/2006/chart",
          "chart",
        ).length
      )
        node.parentNode?.removeChild(node);
      if (name === "Relationship") {
        const target = node.getAttribute("Target") || "";
        if (node.getAttribute("TargetMode") === "External" || !files[targetPart(path, target)])
          node.parentNode?.removeChild(node);
      }
      if (name === "Override" && !files[(node.getAttribute("PartName") || "").replace(/^\//, "")])
        node.parentNode?.removeChild(node);
      if (name === "Default" && !["xml", "rels"].includes(node.getAttribute("Extension")))
        node.parentNode?.removeChild(node);
    }
    output[path] = strToU8(new XMLSerializer().serializeToString(doc));
  }
  return {
    base64: Buffer.from(zipSync(output)).toString("base64"),
    slides: Object.keys(output).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p)).length,
  };
}
