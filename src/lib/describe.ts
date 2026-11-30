import { CONDITIONS } from "../data/conditions.js";
import { scoreAssessment, type AssessmentAnswers } from "./assess.js";
import { detectTone } from "./search.js";
import type { SkinTone } from "../types.js";

export interface DescriptionMatch {
  id: string;
  reason: string;
}

export interface DescriptionResult {
  tone: SkinTone | null;
  emergency: boolean;
  emergencyWhy: string | null;
  matches: DescriptionMatch[];
}

type Rule = [RegExp, (answers: AssessmentAnswers) => void];

const addSymptom = (id: string) => (answers: AssessmentAnswers) => {
  if (!answers.symptoms.includes(id)) answers.symptoms.push(id);
};

// Order matters: later rules overwrite single-valued answers set by earlier ones.
const RULES: Rule[] = [
  [/\b(spots?|dots?|bumps?|rash|pimples?|lesions?|pustules?)\b/, (a) => { a.finding = "spots"; }],
  [/\b(patch|patches|area|discolou?r(ed|ation)?)\b/, (a) => { a.finding = "patch"; }],
  [/\b(swell(ing|en)?|swollen|welts?|puffy|lump)\b/, (a) => { a.finding = "swelling"; }],
  [/\b(lips?|nail ?beds?|nails|tongue|under (the )?eyes?)\b/, (a) => { a.finding = "color-change"; }],
  [/\b(darker|hyperpigment\w*)\b/, (a) => { a.color = "darker"; }],
  [/\b(lighter|white patch\w*|pale patch\w*|loss of colou?r|depigment\w*)\b/, (a) => { a.color = "lighter"; }],
  [/\b(pink|red|redness)\b/, (a) => { a.color = "pink"; }],
  [/\b(yellow|honey)\b/, (a) => { a.color = "yellow"; }],
  [/\b(purple|violet|violaceous|maroon|bruis\w*)\b/, (a) => { a.color = "purple"; }],
  [/\b(gr[ae]y|ashen|dusky|blue|bluish)\b/, (a) => { a.color = "grey"; }],
  [/\b(flat)\b/, (a) => { a.texture = "flat"; }],
  [/\b(raised|bumpy|hives)\b/, (a) => { a.texture = "raised"; }],
  [/\b(dry|scaly|scales?|flaky|peeling|cracked)\b/, (a) => { a.texture = "scaly"; }],
  [/\b(blisters?|blistered|vesicles?)\b/, (a) => { a.texture = "blistered"; }],
  [/\b(crust(ed|y|s)?|weeping|oozing)\b/, (a) => { a.texture = "crusted"; }],
  [/\b(itch\w*|scratch\w*)\b/, addSymptom("itch")],
  [/\b(pain\w*|tender|sore|hurts?)\b/, addSymptom("pain")],
  [/\b(hot|warm)\b/, addSymptom("heat")],
  [/\b(fever\w*|feverish|temperature|very unwell|lethargic|floppy)\b/, addSymptom("fever")],
  [/\b(breath\w*|wheez\w*|throat|chok\w*|collaps\w*)\b/, addSymptom("breathing")],
  [/\b(fades?|blanch(es|ing)?)\b/, (a) => { a.blanching = "yes"; }],
  [/(n't|\b(doesnt|dont|didnt|wont|not|never|no|non))[\s-]*(fade|blanch)/, (a) => { a.blanching = "no"; }],
];

function normalize(text: string): string {
  return text.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ");
}

export function answersFromDescription(text: string): AssessmentAnswers {
  const normalized = normalize(text);
  const answers: AssessmentAnswers = {
    tone: detectTone(normalized),
    finding: null,
    color: null,
    texture: null,
    symptoms: [],
    blanching: null,
  };
  for (const [pattern, apply] of RULES) {
    if (pattern.test(normalized)) apply(answers);
  }
  return answers;
}

function phraseKey(text: string): string {
  return ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
}

function namedConditions(text: string): DescriptionMatch[] {
  const haystack = phraseKey(text);
  const found: DescriptionMatch[] = [];
  for (const condition of CONDITIONS) {
    const hit = [condition.name, ...condition.aliases]
      .map((label) => label.replace(/\s+on$/i, ""))
      .find((label) => haystack.includes(phraseKey(label)));
    if (hit) found.push({ id: condition.id, reason: `mentions “${hit.toLowerCase()}”` });
  }
  return found;
}

export function matchDescription(text: string, limit = 3): DescriptionResult {
  const answers = answersFromDescription(text);
  const assessment = scoreAssessment(answers);

  const matches = namedConditions(text);
  for (const row of assessment.matches) {
    if (!matches.some((match) => match.id === row.condition.id)) {
      matches.push({ id: row.condition.id, reason: row.reason });
    }
  }

  return {
    tone: answers.tone,
    emergency: assessment.emergency,
    emergencyWhy: assessment.emergencyWhy,
    matches: matches.slice(0, limit),
  };
}
