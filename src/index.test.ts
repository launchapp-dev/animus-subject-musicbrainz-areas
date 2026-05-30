import { describe, expect, it } from "vitest";
import {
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
} from "./index";

const config = {
  apiUrl: "https://musicbrainz.org/ws/2",
  query: "area:Nantes",
  userAgent: "animus-test/0.1 (mailto:opensource@launchapp.dev)",
  limit: 25,
};

const area = {
  id: "eedd8c4c-2d89-4cc1-bc3f-07b316c0ea59",
  name: "Nantes",
  "sort-name": "Nantes",
  type: "City",
  score: 100,
  disambiguation: "",
  "life-span": { begin: null, end: null, ended: false },
  "iso-3166-1-codes": null,
  "iso-3166-2-codes": ["FR-44"],
  aliases: [{ name: "Naoned", type: "Area name", locale: "br", primary: true }],
  tags: [{ name: "france", count: 1 }],
  genres: [{ id: "f4d3d547-bc26-4c2d-8147-95eafb5aaf8e", name: "chanson", count: 1 }],
  relations: [{ type: "part of", area: { id: "a4611b85-b6a0-426d-bde8-921846cab801", name: "Loire-Atlantique", type: "Subdivision" } }],
};

describe("MusicBrainz area helpers", () => {
  it("builds ids", () => {
    expect(areaSubjectId(area.id)).toBe("musicbrainz.area:eedd8c4c-2d89-4cc1-bc3f-07b316c0ea59");
    expect(parseAreaSubjectId("musicbrainz.area:eedd8c4c-2d89-4cc1-bc3f-07b316c0ea59")).toBe(area.id);
    expect(() => parseAreaSubjectId("musicbrainz.area:not-a-mbid")).toThrow(/expected id/);
  });

  it("maps areas to subjects", () => {
    const subject = subjectFromRecord(config, area, "2026-05-30T08:00:00Z");
    expect(subject.id).toBe("musicbrainz.area:eedd8c4c-2d89-4cc1-bc3f-07b316c0ea59");
    expect(subject.kind).toBe("musicbrainz.area");
    expect(subject.title).toBe("Nantes - City");
    expect(subject.status).toBe("ready");
    expect(subject.native_status).toBe("city");
    expect(subject.assignee).toBe("Loire-Atlantique");
    expect(subject.priority).toBe(3);
    expect(subject.url).toBe("https://musicbrainz.org/area/eedd8c4c-2d89-4cc1-bc3f-07b316c0ea59");
    expect(subject.custom?.parent_areas).toEqual(["Loire-Atlantique"]);
    expect(subject.custom?.iso_codes).toEqual(["FR-44"]);
  });

  it("extracts area fields", () => {
    expect(areaId(area)).toBe(area.id);
    expect(titleFromRecord(area)).toBe("Nantes - City");
    expect(parentAreas(area)).toEqual(["Loire-Atlantique"]);
    expect(relatedAreas(area)).toEqual(["Loire-Atlantique"]);
    expect(isoCodes(area)).toEqual(["FR-44"]);
    expect(tagNames(area.genres)).toEqual(["chanson"]);
    expect(nativeStatus({ ...area, type: "Subdivision" })).toBe("subdivision");
    expect(lifecycleStatus({ ...area, "life-span": { begin: "2027-01-01" } }, "2026-05-30")).toBe("future");
    expect(lifecycleStatus({ ...area, "life-span": { begin: "1790-01-01", end: "2010-01-01", ended: true } }, "2026-05-30")).toBe("ended");
    expect(statusFromRecord({ ...area, score: 57 })).toBe("in-progress");
    expect(priorityFromRecord({ ...area, "life-span": { begin: "2027-01-01" } }, "2026-05-30")).toBe(2);
    expect(areaTimestamp({ ...area, "life-span": { begin: "1790-01-01" } })).toBe("1790-01-01T00:00:00.000Z");
  });

  it("labels and filters records", () => {
    expect(labelsFromRecord(area, "2026-05-30")).toEqual([
      "musicbrainz",
      "area",
      "city",
      "current",
      "type:City",
      "iso:FR-44",
      "genre:chanson",
      "tag:france",
      "score:100",
    ]);
    expect(matchesConfiguredFilters({ ...config, localQuery: "Loire" }, area)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, localQuery: "does-not-match" }, area)).toBe(false);
    expect(matchesFilters(config, area, { labels_all: ["musicbrainz", "area"] })).toBe(true);
  });

  it("normalizes query filters", () => {
    expect(
      queryWithConfiguredFilters({
        ...config,
        type: "City",
        iso: "FR-44",
        tag: "france",
        begin: "1790-01-01",
        end: "2027-01-01",
      }),
    ).toBe("area:Nantes AND type:City AND iso:FR-44 AND tag:france AND begin:1790-01-01 AND end:2027-01-01");
  });
});
