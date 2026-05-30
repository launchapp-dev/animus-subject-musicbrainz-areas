import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-musicbrainz-areas";
const VERSION = "0.1.0";
const SUBJECT_KIND = "musicbrainz.area";
const DEFAULT_API_URL = "https://musicbrainz.org/ws/2";
const DEFAULT_QUERY = "area:Nantes";
const DEFAULT_USER_AGENT = `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`;

interface Config {
  apiUrl: string;
  query: string;
  type?: string;
  iso?: string;
  tag?: string;
  begin?: string;
  end?: string;
  userAgent: string;
  localQuery?: string;
  limit: number;
}

interface MusicBrainzAlias {
  name?: string;
  "sort-name"?: string;
  type?: string;
  locale?: string | null;
  primary?: boolean | null;
  begin?: string | null;
  end?: string | null;
  ended?: boolean | null;
}

interface MusicBrainzTag {
  count?: number;
  id?: string;
  name?: string;
  disambiguation?: string;
}

interface MusicBrainzLifeSpan {
  begin?: string | null;
  end?: string | null;
  ended?: boolean | null;
}

interface MusicBrainzAreaRelation {
  type?: string;
  direction?: string;
  area?: MusicBrainzArea;
}

interface MusicBrainzArea {
  id?: string;
  name?: string;
  "sort-name"?: string;
  type?: string | null;
  score?: number;
  disambiguation?: string | null;
  "life-span"?: MusicBrainzLifeSpan;
  "iso-3166-1-codes"?: string[] | null;
  "iso-3166-2-codes"?: string[] | null;
  "iso-3166-3-codes"?: string[] | null;
  aliases?: MusicBrainzAlias[];
  tags?: MusicBrainzTag[];
  genres?: MusicBrainzTag[];
  relations?: MusicBrainzAreaRelation[];
}

interface MusicBrainzAreaSearchResponse {
  created?: string;
  count?: number;
  offset?: number;
  areas?: MusicBrainzArea[];
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readConfig(): Config {
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("MUSICBRAINZ_API_URL"), DEFAULT_API_URL),
    query: optionalEnv("MUSICBRAINZ_AREA_QUERY") ?? DEFAULT_QUERY,
    type: optionalEnv("MUSICBRAINZ_AREA_TYPE"),
    iso: optionalEnv("MUSICBRAINZ_AREA_ISO"),
    tag: optionalEnv("MUSICBRAINZ_AREA_TAG"),
    begin: optionalEnv("MUSICBRAINZ_AREA_BEGIN"),
    end: optionalEnv("MUSICBRAINZ_AREA_END"),
    userAgent: optionalEnv("MUSICBRAINZ_USER_AGENT") ?? DEFAULT_USER_AGENT,
    localQuery: optionalEnv("MUSICBRAINZ_AREA_LOCAL_QUERY"),
    limit: readPositiveInt(optionalEnv("MUSICBRAINZ_AREA_LIMIT"), 25, 100),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function areaSubjectId(id: string): string {
  return `${SUBJECT_KIND}:${encodePart(id)}`;
}

function parseAreaSubjectId(id: string): string {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const mbid = decodePart(raw).trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(mbid)) {
    throw new Error(`expected id '${SUBJECT_KIND}:<area-mbid>', got '${id}'`);
  }
  return mbid;
}

function areaId(record: MusicBrainzArea): string {
  return record.id ?? "";
}

function tagNames(tags: MusicBrainzTag[] | undefined): string[] {
  return [...new Set((tags ?? []).map((tag) => tag.name).filter((name): name is string => Boolean(name)))];
}

function normalizedType(value: string | null | undefined): string {
  return value?.toLowerCase().replace(/\s+/g, "-") ?? "area";
}

function nativeStatus(record: MusicBrainzArea): string {
  return normalizedType(record.type);
}

function isoCodes(record: MusicBrainzArea): string[] {
  return [...new Set([...(record["iso-3166-1-codes"] ?? []), ...(record["iso-3166-2-codes"] ?? []), ...(record["iso-3166-3-codes"] ?? [])])];
}

function relatedAreas(record: MusicBrainzArea, relationType?: string): string[] {
  const names = (record.relations ?? [])
    .filter((relation) => !relationType || relation.type === relationType)
    .map((relation) => relation.area?.name)
    .filter((name): name is string => Boolean(name));
  return [...new Set(names)];
}

function parentAreas(record: MusicBrainzArea): string[] {
  return relatedAreas(record, "part of");
}

function areaTimestamp(record: MusicBrainzArea, fallback = new Date().toISOString()): string {
  const begin = record["life-span"]?.begin;
  if (!begin) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(begin)) return `${begin}T00:00:00.000Z`;
  const parsed = new Date(begin);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed.toISOString();
}

function lifecycleStatus(record: MusicBrainzArea, today = new Date().toISOString().slice(0, 10)): "current" | "ended" | "future" | "undated" {
  const lifeSpan = record["life-span"];
  const begin = lifeSpan?.begin ?? undefined;
  const end = lifeSpan?.end ?? undefined;
  if (begin && begin > today) return "future";
  if (lifeSpan?.ended === true || (end && end < today)) return "ended";
  if (begin || lifeSpan?.ended === false || lifeSpan?.ended === null) return "current";
  return "undated";
}

function statusFromRecord(record: MusicBrainzArea, today = new Date().toISOString().slice(0, 10)): SubjectStatus {
  if ((record.score ?? 100) < 70) return "in-progress";
  const lifecycle = lifecycleStatus(record, today);
  if (lifecycle === "ended") return "done";
  return "ready";
}

function priorityFromRecord(record: MusicBrainzArea, today = new Date().toISOString().slice(0, 10)): number {
  const lifecycle = lifecycleStatus(record, today);
  if (lifecycle === "future") return 2;
  if ((record.score ?? 100) < 70) return 2;
  return 3;
}

function titleFromRecord(record: MusicBrainzArea): string {
  const name = record.name ?? areaId(record);
  return record.type ? `${name} - ${record.type}` : name;
}

function labelsFromRecord(record: MusicBrainzArea, today = new Date().toISOString().slice(0, 10)): string[] {
  const labels = new Set<string>(["musicbrainz", "area", nativeStatus(record), lifecycleStatus(record, today)]);
  if (record.type) labels.add(`type:${record.type}`);
  for (const code of isoCodes(record)) labels.add(`iso:${code}`);
  const begin = record["life-span"]?.begin;
  const end = record["life-span"]?.end;
  if (begin) labels.add(`begin:${begin}`);
  if (end) labels.add(`end:${end}`);
  for (const genre of tagNames(record.genres).slice(0, 3)) labels.add(`genre:${genre}`);
  for (const tag of tagNames(record.tags).slice(0, 3)) labels.add(`tag:${tag}`);
  if (record.score !== undefined) labels.add(`score:${Math.floor(record.score / 10) * 10}`);
  return [...labels];
}

function subjectFromRecord(config: Config, record: MusicBrainzArea, fetchedAt = new Date().toISOString(), today = fetchedAt.slice(0, 10)): Subject {
  const parents = parentAreas(record);
  return {
    id: areaSubjectId(areaId(record)),
    kind: SUBJECT_KIND,
    title: titleFromRecord(record),
    description: [record.type, record["sort-name"], isoCodes(record).join(","), parents[0], record.disambiguation].filter(Boolean).join(" ") || `MusicBrainz area ${areaId(record)}`,
    status: statusFromRecord(record, today),
    created_at: areaTimestamp(record, fetchedAt),
    updated_at: fetchedAt,
    labels: labelsFromRecord(record, today),
    assignee: parents[0] ?? record.type ?? undefined,
    url: areaId(record) ? `https://musicbrainz.org/area/${areaId(record)}` : undefined,
    native_status: nativeStatus(record),
    priority: priorityFromRecord(record, today),
    custom: {
      mbid: areaId(record),
      name: record.name,
      sort_name: record["sort-name"],
      type: record.type,
      score: record.score,
      disambiguation: record.disambiguation,
      life_span: record["life-span"],
      iso_codes: isoCodes(record),
      iso_3166_1_codes: record["iso-3166-1-codes"],
      iso_3166_2_codes: record["iso-3166-2-codes"],
      iso_3166_3_codes: record["iso-3166-3-codes"],
      aliases: record.aliases,
      tags: record.tags,
      genres: record.genres,
      relations: record.relations,
      parent_areas: parents,
      related_areas: relatedAreas(record),
      query: queryWithConfiguredFilters(config),
      raw: record,
    },
  };
}

function luceneField(field: string, value: string): string {
  if (/^[A-Za-z0-9_.:-]+$/.test(value)) return `${field}:${value}`;
  return `${field}:"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function queryWithConfiguredFilters(config: Config): string {
  const parts = [config.query];
  if (config.type) parts.push(luceneField("type", config.type));
  if (config.iso) parts.push(luceneField("iso", config.iso));
  if (config.tag) parts.push(luceneField("tag", config.tag));
  if (config.begin) parts.push(luceneField("begin", config.begin));
  if (config.end) parts.push(luceneField("end", config.end));
  return parts.join(" AND ");
}

function matchesConfiguredFilters(config: Config, record: MusicBrainzArea): boolean {
  if (!config.localQuery) return true;
  const needle = config.localQuery.toLowerCase();
  const haystack = [
    record.id,
    record.name,
    record["sort-name"],
    record.type,
    record.disambiguation,
    isoCodes(record).join(" "),
    record["life-span"]?.begin,
    record["life-span"]?.end,
    record.aliases?.map((alias) => [alias.name, alias.locale, alias.type].filter(Boolean).join(" ")).join(" "),
    record.tags?.map((tag) => tag.name).join(" "),
    record.genres?.map((genre) => genre.name).join(" "),
    record.relations?.map((relation) => [relation.type, relation.area?.id, relation.area?.name].filter(Boolean).join(" ")).join(" "),
  ].join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, record: MusicBrainzArea, params: SubjectListParams): boolean {
  if (!areaId(record) || !matchesConfiguredFilters(config, record)) return false;
  const subject = subjectFromRecord(config, record);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

function listLimit(params: SubjectListParams, fallback: number): number {
  const value = params.limit;
  if (value === undefined || !Number.isFinite(value) || value < 1) return fallback;
  return Math.min(Math.trunc(value), fallback);
}

class MusicBrainzAreasClient {
  constructor(private readonly config: Config) {}

  async requestJson<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = new URL(`${this.config.apiUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      try {
        const response = await fetch(url, {
          headers: {
            Accept: "application/json",
            "User-Agent": this.config.userAgent,
          },
        });
        const text = await response.text();
        if (response.status === 503 || response.status === 429) {
          lastError = new Error(`MusicBrainz API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
          continue;
        }
        if (!response.ok) throw new Error(`MusicBrainz API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
        return JSON.parse(text) as T;
      } catch (err) {
        lastError = err;
        if (attempt === 2) break;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  async list(limit = this.config.limit): Promise<MusicBrainzArea[]> {
    const response = await this.requestJson<MusicBrainzAreaSearchResponse>("/area/", {
      query: queryWithConfiguredFilters(this.config),
      fmt: "json",
      limit,
    });
    return response.areas ?? [];
  }

  async get(id: string): Promise<MusicBrainzArea> {
    return this.requestJson<MusicBrainzArea>(`/area/${encodePart(id)}`, {
      fmt: "json",
      inc: "aliases+tags+genres+area-rels",
    });
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: MusicBrainzAreasClient; config: Config } | null = null;
  const runtime = (): { client: MusicBrainzAreasClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new MusicBrainzAreasClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const records = await client.list(listLimit(params, config.limit));
      return {
        subjects: records.filter((record) => matchesFilters(config, record, params)).map((record) => subjectFromRecord(config, record)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromRecord(config, await client.get(parseAreaSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["city", "country", "subdivision", "municipality", "area"],
        status_dispatch_hints: [
          { native_status: "city", status: "ready" },
          { native_status: "country", status: "ready" },
        ],
        custom_fields: ["mbid", "name", "sort_name", "type", "score", "disambiguation", "life_span", "iso_codes", "iso_3166_1_codes", "iso_3166_2_codes", "iso_3166_3_codes", "aliases", "tags", "genres", "relations", "parent_areas", "related_areas", "query", "raw"],
      };
    },
    async health() {
      try {
        const { client, config } = runtime();
        await client.list(Math.min(1, config.limit));
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  MusicBrainzAreasClient,
  areaId,
  areaSubjectId,
  areaTimestamp,
  isoCodes,
  labelsFromRecord,
  lifecycleStatus,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  parentAreas,
  parseAreaSubjectId,
  priorityFromRecord,
  queryWithConfiguredFilters,
  relatedAreas,
  statusFromRecord,
  subjectFromRecord,
  tagNames,
  titleFromRecord,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "MusicBrainz area search subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "MUSICBRAINZ_AREA_QUERY", description: `Optional MusicBrainz Lucene area query. Defaults to ${DEFAULT_QUERY}.`, required: false },
    { name: "MUSICBRAINZ_AREA_TYPE", description: "Optional MusicBrainz area type filter appended to the area query, such as City.", required: false },
    { name: "MUSICBRAINZ_AREA_ISO", description: "Optional ISO 3166 code filter appended to the area query.", required: false },
    { name: "MUSICBRAINZ_AREA_TAG", description: "Optional tag filter appended to the area query.", required: false },
    { name: "MUSICBRAINZ_AREA_BEGIN", description: "Optional area begin date filter appended to the area query.", required: false },
    { name: "MUSICBRAINZ_AREA_END", description: "Optional area end date filter appended to the area query.", required: false },
    { name: "MUSICBRAINZ_USER_AGENT", description: "Optional meaningful MusicBrainz User-Agent with app and contact information.", required: false },
    { name: "MUSICBRAINZ_API_URL", description: `Optional MusicBrainz API base URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "MUSICBRAINZ_AREA_LOCAL_QUERY", description: "Optional local text query applied to areas after fetch.", required: false },
    { name: "MUSICBRAINZ_AREA_LIMIT", description: "Optional maximum area count from 1 to 100. Defaults to 25.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
