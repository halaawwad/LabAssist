import { zipSync, strToU8, unzipSync, strFromU8 } from "fflate";
import { completedTemplate } from "../../src/reports/services/presentation-template";
import { PresentationTemplatesController } from "../../src/reports/controllers/presentation-templates.controller";
const P = "http://schemas.openxmlformats.org/presentationml/2006/main",
  A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const pack = (values: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, strToU8(v)])));
const source = () => ({
  "[Content_Types].xml":
    '<Types><Default Extension="png"/><Default Extension="xml"/><Default Extension="rels"/><Override PartName="/ppt/presentation.xml"/><Override PartName="/ppt/media/private.png"/></Types>',
  "_rels/.rels":
    '<Relationships><Relationship Id="rId1" Target="ppt/presentation.xml"/></Relationships>',
  "ppt/presentation.xml": `<p:presentation xmlns:p="${P}"><p:sldSz cx="9144000" cy="5143500"/><p:notesMasterIdLst/></p:presentation>`,
  "ppt/slides/slide1.xml": `<p:sld xmlns:p="${P}" xmlns:a="${A}"><p:cSld><p:spTree><p:grpSp><p:grpSpPr><a:xfrm><a:off x="1000" y="2000"/><a:ext cx="2000" cy="3000"/></a:xfrm></p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr name="PRIVATE STUDENT" descr="PRIVATE DESCRIPTION" title="PRIVATE TITLE"/></p:nvSpPr><p:spPr><a:xfrm><a:off x="100" y="200"/><a:ext cx="40000" cy="50000"/></a:xfrm><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr><p:txBody><a:p><a:r><a:rPr sz="3200" b="1"/><a:t>PRIVATE CONTENT</a:t></a:r></a:p></p:txBody></p:sp></p:grpSp><p:pic><p:nvPicPr/></p:pic><p:sp><p:nvSpPr><p:cNvPr name="Empty"/></p:nvSpPr><p:txBody><a:p><a:r><a:t> </a:t></a:r></a:p></p:txBody></p:sp><a:blipFill/><a:hlinkClick/><a:hlinkMouseOver/><p:extLst/><p:custDataLst/><p:graphicFrame><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"/></p:graphicFrame><p:graphicFrame><a:tbl/></p:graphicFrame></p:spTree></p:cSld></p:sld>`,
  "ppt/slides/_rels/slide1.xml.rels":
    '<Relationships><Relationship Id="layout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="image" Target="../media/private.png"/><Relationship Id="web" TargetMode="External" Target="https://private.invalid/"/><Relationship Id="absolute" Target="/ppt/theme/theme1.xml"/><Relationship Id="missing"/></Relationships>',
  "ppt/slideLayouts/slideLayout1.xml": `<p:sldLayout xmlns:p="${P}" xmlns:a="${A}"><a:solidFill><a:srgbClr val="FFE9E9"/></a:solidFill></p:sldLayout>`,
  "ppt/theme/theme1.xml": `<a:theme xmlns:a="${A}"><a:themeElements><a:fontScheme name="Original fonts"/></a:themeElements></a:theme>`,
  "ppt/media/private.png": "PRIVATE PHOTO",
  "ppt/notesSlides/notesSlide1.xml": "PRIVATE NOTES",
  "docProps/core.xml": "PRIVATE AUTHOR",
});
const output = (bytes: Uint8Array) =>
  Object.fromEntries(
    Object.entries(unzipSync(Buffer.from(completedTemplate(bytes).base64, "base64"))).map(
      ([k, v]) => [k, strFromU8(v)],
    ),
  );
describe("Exact completed design package", () => {
  it("preserves original design, groups, masters/layouts and typography while emptying content", () => {
    const original = source(),
      result = output(pack(original));
    expect(result["ppt/slideLayouts/slideLayout1.xml"]).toBe(
      original["ppt/slideLayouts/slideLayout1.xml"],
    );
    expect(result["ppt/theme/theme1.xml"]).toBe(original["ppt/theme/theme1.xml"]);
    expect(result["ppt/slides/slide1.xml"]).toContain('x="1000" y="2000"');
    expect(result["ppt/slides/slide1.xml"]).toContain('sz="3200" b="1"');
    expect(result["ppt/slides/slide1.xml"]).toContain('val="FF0000"');
    expect(Object.values(result).join(" ")).not.toContain("PRIVATE");
    expect(result["ppt/slides/slide1.xml"]).toContain('name="Template text"');
    expect(result["ppt/slides/slide1.xml"]).toContain("<a:tbl/>");
    expect(result["ppt/slides/slide1.xml"]).not.toContain("c:chart");
    expect(result["ppt/media/private.png"]).toBeUndefined();
    expect(result["ppt/slides/_rels/slide1.xml.rels"]).toContain('Id="layout"');
    expect(result["ppt/slides/_rels/slide1.xml.rels"]).toContain('Id="absolute"');
    expect(result["ppt/slides/_rels/slide1.xml.rels"]).not.toContain('Id="web"');
    expect(result["_rels/.rels"]).toContain("ppt/presentation.xml");
  });
  it.each([0, 100000001])("rejects empty/oversized input (%s)", (size) =>
    expect(() => completedTemplate(new Uint8Array(size))).toThrow(),
  );
  it("rejects missing slides, unsafe declarations and malformed XML", () => {
    expect(() => completedTemplate(pack({ "ppt/presentation.xml": "<x/>" }))).toThrow(
      "No template slides",
    );
    const docs = source();
    docs["ppt/presentation.xml"] = "<!DOCTYPE x><x/>";
    expect(() => completedTemplate(pack(docs))).toThrow("Unsupported XML");
    docs["ppt/presentation.xml"] = "<p:presentation";
    expect(() => completedTemplate(pack(docs))).toThrow();
  });
  it("supports unlabelled empty shapes without inventing content", () => {
    const docs = source();
    docs["ppt/slides/slide1.xml"] =
      `<p:sld xmlns:p="${P}" xmlns:a="${A}"><p:sp><p:txBody/></p:sp></p:sld>`;
    expect(output(pack(docs))["ppt/slides/slide1.xml"]).not.toContain("Your project");
  });
});
describe("Template consent and access", () => {
  it("lists and serves only authorised designs, never the raw original package", async () => {
    const db: any = {
      $queryRawUnsafe: jest
        .fn()
        .mockResolvedValue([{ id: "p", name: "ShopMate", content: pack(source()) }]),
    };
    const c = new PresentationTemplatesController(db);
    expect(await c.list({ actor: { role: "STUDENT" } as any })).toHaveLength(1);
    const result = await c.design({ actor: { role: "SUPERVISOR" } as any }, "p");
    expect(result).not.toHaveProperty("content");
    expect(
      Object.values(unzipSync(Buffer.from(result.base64, "base64")))
        .map((v) => strFromU8(v))
        .join(" "),
    ).not.toContain("PRIVATE");
    await expect(c.list({ actor: { role: "WORKSHOP_MANAGER" } as any })).rejects.toThrow();
    db.$queryRawUnsafe.mockResolvedValueOnce([]);
    await expect(c.design({ actor: { role: "STUDENT" } as any }, "missing")).rejects.toThrow();
  });
  it("requires project membership, explicit boolean consent and allows revocation", async () => {
    const db: any = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ allowed: true }]),
      $executeRawUnsafe: jest.fn(),
    };
    const c = new PresentationTemplatesController(db),
      req: any = { actor: { id: "a", role: "STUDENT" } };
    expect(await c.permission(req, "p")).toEqual({ allowed: true });
    expect(await c.consent(req, "p", false)).toEqual({ allowed: false });
    expect(db.$executeRawUnsafe).toHaveBeenCalledWith(expect.any(String), "p", false, "a");
    await expect(c.consent(req, "p", "true")).rejects.toThrow();
    await expect(c.permission({ actor: { role: "SUPERVISOR" } as any }, "p")).rejects.toThrow();
    db.$queryRawUnsafe.mockResolvedValueOnce([]);
    await expect(c.consent(req, "p", true)).rejects.toThrow();
    db.$queryRawUnsafe.mockResolvedValueOnce([{}]).mockResolvedValueOnce([]);
    expect(await c.permission(req, "p")).toEqual({ allowed: false });
  });
});
