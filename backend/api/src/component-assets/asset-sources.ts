/**
 * Ready-made 3D model sources that were evaluated for Sprint 6 Part 2.
 *
 * Only sources whose licence allows automated retrieval, conversion and redistribution
 * to students are enabled. Everything else is listed so the decision is explicit and
 * reviewable; LabAssist never logs in, scrapes, bypasses CAPTCHAs or paywalls, or
 * hotlinks third-party models at runtime.
 */
export interface AssetProvider {
  id: string;
  name: string;
  /** Whether LabAssist may download, convert and serve models from this source. */
  automatedRetrieval: boolean;
  access: string;
  formats: string[];
  licence: string;
  decision: string;
}

export const ASSET_PROVIDERS: readonly AssetProvider[] = [
  {
    id: "kicad-packages3d",
    name: "KiCad 3D model library (gitlab.com/kicad/libraries/kicad-packages3D)",
    automatedRetrieval: true,
    access: "Public Git repository; files can be fetched by revision without an account.",
    formats: ["STEP (current revision; VRML files are no longer in the repository)"],
    licence: "CC-BY-SA 4.0 with the KiCad libraries exception for designs.",
    decision:
      "Enabled for package-level models. Converted models are redistributed under CC-BY-SA 4.0 with attribution, the licence text and a change notice. Models are generic packages, never claimed as manufacturer-exact.",
  },
  {
    id: "manufacturer",
    name: "Manufacturer CAD downloads (for example TI via Ultra Librarian)",
    automatedRetrieval: false,
    access: "Usually behind an account or a third-party CAD portal.",
    formats: ["STEP", "vendor ECAD formats"],
    licence: "Per-manufacturer terms; typically for use in the customer's own designs.",
    decision: "Not retrieved automatically. Could be curated manually where a manufacturer grants redistribution.",
  },
  {
    id: "snapmagic",
    name: "SnapMagic (formerly SnapEDA)",
    automatedRetrieval: false,
    access: "Free account required for downloads; API for approved partners.",
    formats: ["STEP"],
    licence: "Site terms allow use in designs and restrict redistribution of library content.",
    decision: "Not used: login-gated and redistribution to students is not permitted.",
  },
  {
    id: "ultra-librarian",
    name: "Ultra Librarian",
    automatedRetrieval: false,
    access: "Free account required; no public bulk API.",
    formats: ["STEP"],
    licence: "Site terms restrict redistribution.",
    decision: "Not used: login-gated and not redistributable.",
  },
  {
    id: "samacsys",
    name: "SamacSys / Component Search Engine",
    automatedRetrieval: false,
    access: "Free account required.",
    formats: ["STEP"],
    licence: "Models are provided for use in the user's designs; redistribution is not granted.",
    decision: "Not used: login-gated and not redistributable.",
  },
  {
    id: "traceparts",
    name: "TraceParts",
    automatedRetrieval: false,
    access: "Free account required; partner API.",
    formats: ["STEP", "STL", "and other formats"],
    licence: "Terms restrict redistribution of downloaded CAD content.",
    decision: "Not used: login-gated and not redistributable.",
  },
  {
    id: "grabcad",
    name: "GrabCAD Community",
    automatedRetrieval: false,
    access: "Account required; community uploads with varying or missing licences.",
    formats: ["STEP", "STL", "SLDPRT", "and others"],
    licence: "Per-upload; many models have no clear licence for redistribution.",
    decision: "Not used: licensing is uncertain per model and models are not identity-verified.",
  },
];

export const providerById = (id: string) => ASSET_PROVIDERS.find((provider) => provider.id === id);
