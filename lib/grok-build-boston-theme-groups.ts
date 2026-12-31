/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

/** The only ideas on the poll. Every suggestion lands in one of these. */
export const THEME_GROUPS = [
  "Agents",
  "Boston",
  "Health and science",
  "Games and play",
  "Space and robots",
  "Work and money",
  "Security",
  "Learning and making",
  "A seasonal theme",
] as const;

export type ThemeGroupName = (typeof THEME_GROUPS)[number];

const UNSURE = new Set([
  "any",
  "yes",
  "n/a",
  "na",
  "idk",
  "i'm not sure",
  "i’m not sure",
  "no idea",
  "no clue",
  "not sure",
  "random",
  "i shall ponder",
  "anything is fine for first meet",
  "anything it can be",
  "is there a theme for the build?",
  ".",
  "..",
  "/",
  "rsi",
  "unsure",
  "pink",
  "new adventure",
  "show me the work",
  "the theme should be pajamas",
  "confrim withmilo",
  "arithmatic..",
  "arithmatic",
  "2027",
  "black and whie",
  "black and white",
  "signal vs. noise",
  "signal vs noise",
  "baked beans",
  "norman conquest",
  "vibes",
  "new age",
  "classyb",
  "puppies and rainbows",
  "black",
  "casual formal",
  "b99",
  "sky",
  "pip",
  "interested",
  "artifical",
  "suit?",
  "suit",
  "make your mark!!",
  "make your mark",
  "opportunity",
  "anything but an app hack",
  "what's the next 4 years looking like?",
  "what’s the next 4 years looking like?",
  "hack the planet!",
  "hack the planet",
  "hack everything",
  "saving humanity",
  "everyone's project working on",
  "american revolution",
  "waterworks",
  "t",
  "build",
  "building",
  "ai",
  "ai?",
  "anti-openai",
  "anything which solves all major problem",
  "if you are asking for attendants, no theme! it's gonna be cold. otherwise, e/acc!",
]);

/**
 * The one idea a suggestion belongs to.
 * A specific subject wins over the broad agents idea.
 * Gibberish and non-answers return null and stay off the poll.
 */
export function themeTypeFor(raw: string): ThemeGroupName | null {
  const text = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!text || UNSURE.has(text) || /^(not sure|no idea|no clue|anything)\b/.test(text)) {
    return null;
  }
  if (
    hasAny(text, [
      "getting around",
      "snow-day",
      "t delay",
      "bike route",
      "local life",
      "local problem",
      "gis",
      "boston",
      "greater boston",
      "green line",
      "apartment",
      "real estate",
      "prop tech",
      "trash pickup",
    ]) ||
    (text.length <= 80 && hasAny(text, ["mbta", "311", "bluebike", "parking"]))
  ) {
    return "Boston";
  }
  if (hasAny(text, ["buy something", "budget"]) && hasAny(text, ["fashion", "style"])) {
    return "Work and money";
  }
  if (hasAny(text, ["specialization", "academic town", "post-industrial"])) {
    return "Learning and making";
  }
  if (
    hasAny(text, [
      "holiday",
      "christmas",
      "new year",
      "winter",
      "valentine",
      "halloween",
      "burning man",
      "snow",
      "pantone",
      "fashion",
      "resolution",
      "seasonal",
      "apres ski",
      "deep red",
    ])
  ) {
    return "A seasonal theme";
  }
  if (
    hasAny(text, [
      "cyber",
      "security",
      "privacy",
      "pqc",
      "secure",
      "alignment",
      "trustworthy",
      "governance",
      "access control",
      "defense",
      "engendering",
      "resilien",
      "resilian",
      "safety",
      "encryption",
      "skynet",
    ])
  ) {
    return "Security";
  }
  if (
    hasAny(text, [
      "health",
      "healthcare",
      "bio",
      "biotech",
      "biology",
      "neuro",
      "patient",
      "pediatric",
      "diagnosis",
      "drug",
      "clinician",
      "life science",
      "aixbio",
      "bci",
      "science",
      "pharmacy",
      "fatigue",
      "humanitarian",
      "nutrition",
      "scientific",
      "evolution",
    ])
  ) {
    return "Health and science";
  }
  if (hasAny(text, ["school", "tutor", "educat", "student", "classroom", "creative", "collaborat"])) {
    return "Learning and making";
  }
  if (
    hasAny(text, [
      "robot",
      "hardware",
      "physical",
      "chip",
      "industrial",
      "sensor",
      "iot",
      "factory line",
      "aviation",
      "embedded",
      "off the screen",
      "ai irl",
      "xr",
      "without the need of touch",
    ])
  ) {
    return "Space and robots";
  }
  if (
    hasAny(text, [
      "space",
      "rocket",
      "saturn",
      "kerbal",
      "star wars",
      "starship",
      "spaceship",
      "sputnik",
      "meteor",
      "mos eisley",
      "alien",
      "exploration summit",
      "odyssey",
      "aviation",
    ])
  ) {
    return "Space and robots";
  }
  if (
    hasAny(text, ["boston", "civic", "transit", "transportation", "open data", "sidewalk", "housing", "rental", "residential"]) ||
    (text.length <= 80 && hasAny(text, ["mbta", "311", "bluebike", "parking"]))
  ) {
    return "Boston";
  }
  if (
    hasAny(text, [
      "game",
      "sport",
      "soccer",
      "racing",
      "formula",
      "marathon",
      "wordle",
      "puzzle",
      "gaming",
      "gamif",
      "dance",
      "dating",
      "social media",
      "social software",
      "jersey",
      "mario",
      "nintendo",
      "kart",
      "cop or drop",
      "party",
      "social network",
      "connecting people",
      "karaoke",
      "laser tag",
    ]) || text.includes("game")
  ) {
    return "Games and play";
  }
  if (
    hasAny(text, [
      "finance",
      "fintech",
      "trading",
      "crypto",
      "stock",
      "invest",
      "arbitrage",
      "job",
      "startup",
      "marketing",
      "small business",
      "lead gen",
      "leads",
      "client",
      "campaign",
      "enterprise",
      "consumer",
      "gig",
      "market",
      "product",
      "productivity",
      "infrastructure",
      "operations",
      "shark",
      "report",
      "cold climate",
      "travel",
      "billion",
      "social intelligence",
      "entrepreneur",
      "niche",
      "sales",
      "revops",
      "hiring",
      "infra",
      "moat",
      "one person compan",
      "founder",
      "branding",
      "dealership",
      "inventory",
      "nbu",
      "competition",
      "native company",
    ])
  ) {
    return "Work and money";
  }
  if (
    hasAny(text, [
      "agent",
      "bot",
      "swarm",
      "workflow",
      "automation",
      "automate",
      "orchestration",
      "assistant",
      "assitant",
      "autonomous",
      "grok",
      "llm",
      "token",
      "productivity",
      "software factor",
      "superintelligence",
      "decision making",
      "systems focused",
      "agi",
      "orchestrat",
      "control cursor",
      "eval",
      "world model",
    ])
  ) {
    return "Agents";
  }
  if (
    hasAny(text, [
      "design",
      "ux",
      "ui",
      "hackathon",
      "open source",
      "ship",
      "publish",
      "art",
      "creative",
      "quiz",
      "research",
      "unfinished",
      "finishing",
      "user-friendly",
      "user experience",
      "expertise",
      "builder",
      "remake",
      "interact with computer",
      "6 hour",
      "multiple different projects",
      "weird",
      "creativity",
      "video",
      "music",
      "content creator",
      "coding",
      "applied ai",
      "in teams",
      "foundry",
      "forged",
      "transformer",
      "y2k",
      "built with ai",
      "rust",
      "study",
      "baking",
      "self-actual",
      "self-improvement",
      "work experience",
      "passionate",
    ])
  ) {
    return "Learning and making";
  }
  return null;
}

function hasAny(text: string, words: string[]): boolean {
  return words.some((word) => (word.includes(" ") ? text.includes(word) : hasStem(text, word)));
}

function hasStem(text: string, stem: string): boolean {
  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ending = stem.length <= 3 ? "(?:s|es)?" : "";
  const boundary = stem.length <= 3 ? "([^a-z0-9]|$)" : "";
  return new RegExp(`(^|[^a-z0-9])${escaped}${ending}${boundary}`, "i").test(text);
}
