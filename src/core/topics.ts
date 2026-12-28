/**
 * Groups decisions about the same treatment, although each reviewer names it differently:
 * "wegovy", "semaglutide [wegovy]" and "semaglutide 2.4 mg injection" are one topic.
 */
import type { Decision } from './evidence.ts';
import { OTHER_NAMES, sameTreatment, shownGroup, shownName } from './names.ts';

/** The smallest number of decisions a topic needs before it may speak for itself. */
export const MIN_TOPIC = 25;

const NOISE =
  /\b(\d+([.,/-]\d+)*\s*(mg|mcg|ml|g|iu|units?|%|hours?|days?|weeks?|visits?|sessions?|months?)?(\/\w+)?|tablets?|capsules?|injections?|injectable|solution|subcutaneous|intravenous|oral|topical|cream|ointment|gel|pens?|auto-?injectors?|sensoready|sureclick|flexpro|flextouch|pump|syringes?|kits?|extended.release|er|xr|hcl|sodium|treatments?|therapy|medication|services?|procedure|requested|continued|level of care|for|and|with|of|the|per|every|daily|weekly)\b/g;

function cleanName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9%./ -]+/g, ' ')
    .replace(NOISE, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "crisaborole [eucrisa]" gives both names, the generic one first. */
export function treatmentNames(value: string): string[] {
  const inside = [...value.matchAll(/[[(]([^\])]+)[\])]/g)].flatMap((match) => match[1].split(/[,;/]/));
  const names = [value.replace(/[[(][^\])]*[\])]?/g, ' '), ...inside].map(cleanName);
  return [...new Set(names.filter((name) => name.length >= 3).map(sameTreatment))];
}

export interface Topic {
  id: string;
  /** Shown to people: "Semaglutide (Wegovy)". */
  name: string;
  /** Every spelling that leads here. */
  names: string[];
  group: string;
  parent: string | null;
}

export interface TopicMap {
  topics: Map<string, Topic>;
  /** Spelling to topic id. */
  lookup: Map<string, string>;
}

/** A treatment without its counts: enough to find it by any of its names. */
export interface TopicEntry {
  id: string;
  name: string;
  parent: string | null;
  /** How many appeals were decided. */
  decided: number;
}

export interface TopicIndex {
  topics: Map<string, TopicEntry>;
  lookup: Map<string, string>;
}

const slug = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export const groupId = (group: string): string => `group-${slug(group)}`;

/** Follows spelling links to one representative. */
class Links {
  private readonly parent = new Map<string, string>();

  find(name: string): string {
    const up = this.parent.get(name);
    if (up === undefined || up === name) return name;
    const root = this.find(up);
    this.parent.set(name, root);
    return root;
  }

  join(a: string, b: string): void {
    this.parent.set(this.find(a), this.find(b));
  }
}

type Named = Pick<Decision, 'treatment' | 'group'>;

export function buildTopics(decisions: readonly Named[]): TopicMap {
  const count = new Map<string, number>();
  /** How often a spelling is the name itself and not the one in brackets. */
  const asMain = new Map<string, number>();
  const pairs = new Map<string, number>();
  for (const { treatment } of decisions) {
    const [main, ...others] = treatmentNames(treatment);
    if (!main) continue;
    asMain.set(main, (asMain.get(main) ?? 0) + 1);
    for (const name of [main, ...others]) count.set(name, (count.get(name) ?? 0) + 1);
    for (const other of others) pairs.set(`${main}|${other}`, (pairs.get(`${main}|${other}`) ?? 0) + 1);
  }

  // Two spellings are the same treatment when reviewers wrote them together again and again.
  const links = new Links();
  for (const [pair, times] of [...pairs].sort((a, b) => b[1] - a[1])) {
    const [main, other] = pair.split('|');
    const rarer = Math.min(count.get(main) ?? 0, count.get(other) ?? 0);
    if (times >= 3 && times / rarer >= 0.3) links.join(other, main);
  }

  const members = new Map<string, string[]>();
  for (const name of count.keys()) {
    const root = links.find(name);
    members.set(root, [...(members.get(root) ?? []), name]);
  }

  const size = new Map<string, number>();
  const groups = new Map<string, Map<string, number>>();
  for (const { treatment, group } of decisions) {
    const [main] = treatmentNames(treatment);
    if (!main) continue;
    const root = links.find(main);
    size.set(root, (size.get(root) ?? 0) + 1);
    const seen = groups.get(root) ?? new Map<string, number>();
    seen.set(group, (seen.get(group) ?? 0) + 1);
    groups.set(root, seen);
  }

  const topics = new Map<string, Topic>();
  const lookup = new Map<string, string>();
  for (const { group } of decisions) {
    const id = groupId(group);
    if (!topics.has(id)) topics.set(id, { id, name: shownGroup(group), names: [], group, parent: null });
  }
  for (const [root, names] of members) {
    if ((size.get(root) ?? 0) < MIN_TOPIC) continue;
    const byUse = names.sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
    const group = [...(groups.get(root) ?? [])].sort((a, b) => b[1] - a[1])[0][0];
    const [first] = [...names].sort((a, b) => (asMain.get(b) ?? 0) - (asMain.get(a) ?? 0));
    const second = byUse.find((name) => name !== first && !name.includes(first) && !first.includes(name));
    const id = slug(first);
    topics.set(id, {
      id,
      name: shownName(id, first, second && (count.get(second) ?? 0) >= 5 ? second : undefined),
      names: byUse,
      group,
      parent: groupId(group),
    });
    for (const name of names) lookup.set(name, id);
  }
  return { topics, lookup };
}

/** The topic of a treatment, or its group when the treatment is too rare to stand alone. */
export function topicOf(map: TopicMap, { treatment, group }: Named): string {
  for (const name of treatmentNames(treatment)) {
    const id = map.lookup.get(name);
    if (id) return id;
  }
  return groupId(group);
}

/**
 * The topic of a treatment written in anyone's words, such as "MRI of the lumbar spine without contrast": an exact
 * spelling first, then the longest known spelling inside it. Null when nothing matches.
 */
export function findTopic(map: Pick<TopicMap, 'lookup'>, treatment: string): string | null {
  const names = treatmentNames(treatment);
  for (const name of names) {
    const id = map.lookup.get(name);
    if (id) return id;
  }
  const inside = [...map.lookup.keys(), ...OTHER_NAMES.keys()]
    .filter((known) => names.some((name) => ` ${name} `.includes(` ${known} `)))
    .sort((a, b) => b.length - a.length);
  return inside.length > 0 ? (map.lookup.get(sameTreatment(inside[0])) ?? null) : null;
}
