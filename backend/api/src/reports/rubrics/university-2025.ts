export const FINAL_RUBRIC = [
  [
    "cover",
    "University, faculty, department, title, student/supervisor names/date, unnumbered cover and degree-fulfilment statement.",
  ],
  ["acknowledgment", "Acknowledge contributions/funding. Dedication is optional."],
  ["disclaimer", "Attachment A university/department liability disclaimer."],
  [
    "contents",
    "Contents and subdivisions match pages; Roman front matter, Arabic body from Introduction.",
  ],
  ["figures", "Figure captions and index correspond to pages; not applicable if no figures."],
  ["tables", "Table captions and index correspond to pages; not applicable if no tables."],
  ["abbreviations", "Definitions of used abbreviations; nomenclature is optional."],
  [
    "abstract",
    "At most one page; what/how/results; no references to bibliography, figures, tables or report sections; define needed acronyms.",
  ],
  ["introduction", "Background, objectives, significance, report organization."],
  ["background", "Theoretical background and previous work."],
  ["methodology", "Repeatable materials, apparatus, procedures and safety precautions."],
  ["standards", "Relevant engineering standards/codes and their application."],
  [
    "constraints",
    "Relevant design constraints/trade-offs. Listed economic/environmental/societal/political/ethical/safety/manufacturability/sustainability categories are examples, not all universally mandatory.",
  ],
  [
    "results",
    "Supported results/analysis, measurement uncertainty where applicable, units, explained figures/tables.",
  ],
  [
    "discussion",
    "Interpretation, comparison, contribution, implications and limitations. May be combined with Results.",
  ],
  [
    "conclusions",
    "Findings, learning, feasible recommendations, future work/open problems without repeated discussion.",
  ],
  [
    "references",
    "Consistent references/citations. APA or numeric/Vancouver permitted. Appendices conditional.",
  ],
] as const;
export const FINAL_RUBRIC_ENGINE = "university-2025-advisory-v1";

export const PRESENTATION_RUBRIC = [ ['title','Project title, authors and supervisor.'], ['objectives','Problem, motivation and objectives.'], ['methodology','Design and implementation explained clearly.'], ['results','Actual results and supporting evidence.'], ['discussion','Limitations and interpretation.'], ['conclusions','Conclusions and future work.'], ['references','Sources credited when used.'], ['readability','Slide readability, density and figure legibility require manual visual verification.'] ] as const;
