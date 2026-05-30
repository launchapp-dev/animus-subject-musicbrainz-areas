# animus-subject-musicbrainz-areas

Animus subject backend for MusicBrainz area search results.

The plugin queries the MusicBrainz area search API, maps cities, countries, subdivisions, and other areas into Animus subjects, and supports local filtering by status, assignee, labels, and update time.

## Configuration

All settings are optional.

| Environment variable | Description |
| --- | --- |
| `MUSICBRAINZ_AREA_QUERY` | MusicBrainz Lucene area query. Defaults to `area:Nantes`. |
| `MUSICBRAINZ_AREA_TYPE` | MusicBrainz area type filter appended to the query, such as `City`. |
| `MUSICBRAINZ_AREA_ISO` | ISO 3166 code filter appended to the query. |
| `MUSICBRAINZ_AREA_TAG` | Tag filter appended to the query. |
| `MUSICBRAINZ_AREA_BEGIN` | Area begin date filter appended to the query. |
| `MUSICBRAINZ_AREA_END` | Area end date filter appended to the query. |
| `MUSICBRAINZ_USER_AGENT` | Meaningful MusicBrainz User-Agent with app and contact information. |
| `MUSICBRAINZ_API_URL` | API base URL. Defaults to `https://musicbrainz.org/ws/2`. |
| `MUSICBRAINZ_AREA_LOCAL_QUERY` | Local text query applied after fetch. |
| `MUSICBRAINZ_AREA_LIMIT` | Maximum areas to return, 1-100. Defaults to `25`. |

## Development

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run manifest
```

## Install

```bash
animus plugin install launchapp-dev/animus-subject-musicbrainz-areas
```
