// Builds the catalogue's country and flag questions, with the countries as
// places and their outlines, and borders.json, from Natural Earth's 1:50m
// countries (public domain). See write-catalogue.ts.
//
// Usage: node --import amaro/transform --enable-source-maps scripts/build-regions.ts [countries.geojson [breakaway_disputed_areas.geojson]]
// Without paths it downloads the files from the Natural Earth repository.
//
// Each sovereign country has a country round (its name) and a flag round,
// with one answer for both. A country of at least POINT_BELOW_KM2 is painted
// whole, as an outline. A country with disputed borders has the disputed
// land cut out of its outline and kept as its own, which scoring ignores
// (see DISPUTED). Each keeps its largest landmass, the islands of at least
// MIN_PART_KM2 chained to it within CHAIN_KM, and every smaller island within
// CHAIN_KM of those (so Sicily, Crete and the Aegean stay; the Canaries and
// Svalbard go), except the PAINTED_WHOLE, which keep all their land. The
// tolerance is a fifth of the country's equivalent radius, sqrt(area / pi):
// the scale the region kernel was calibrated at. Outlines are simplified to
// about SIMPLIFY_DEG (Douglas-Peucker), far finer than any tolerance, and
// rounded to match. A smaller country is painted too when spread over islands
// or long (spreadLand); the rest are asked as a point, with a tolerance from
// POINT_TOLERANCE_KM, as is a country whose land the scoring cells mostly
// miss (SCATTERED).
//
// borders.json holds every flag country's land, coarser (BORDER_SIMPLIFY_DEG,
// islands under BORDER_MIN_KM2 left out), for the reveal of a flag round:
// which country is under the pointer, and which one a player's paint is in.
// It also holds the areas where it names no country (none): those Natural
// Earth marks indeterminate (part of Western Sahara, Palestine, the Siachen
// Glacier), the rest of Western Sahara, and Crimea. Each ring is a flat list of [lon, lat] steps in hundredths of a degree
// (the first step from 0, 0), which gzips to about a third of plain
// coordinates. A small or scattered country (asked as a point, on land)
// also has near: the distance from its answer that counts as the country
// too, since its islands are too small to hit (pointToleranceKm, from its size).
import { readFileSync, writeFileSync } from "node:fs"
import polygonClipping from "polygon-clipping"
import type { Box, LatLon, MultiPolygon, Polygon, Ring } from "../src/geo.ts"
import { AnswerType, ClueType, QuestionType, Surface } from "../src/questions.ts"
import { NATURAL_EARTH_URL, parseFeatures, type Feature } from "./natural-earth.ts"
import { writeQuestions, type Outlines, type StoredPlace, type StoredQuestion } from "./write-catalogue.ts"
import {
  POINT_BELOW_KM2,
  MIN_KEPT_SHARE,
  areaOf,
  cellsOf,
  centroid,
  islandAnswer,
  keptParts,
  distanceKm,
  pointToleranceKm,
  polygonAreaKm2,
  polygonsOf,
  regionToleranceKm,
  ringAreaKm2,
  simplified,
  simplifyRing,
  slug,
  spreadLand
} from "./outline.ts"

const NE_URL = `${NATURAL_EARTH_URL}/ne_50m_admin_0_countries.geojson`
const NE_DISPUTED_URL = `${NATURAL_EARTH_URL}/ne_50m_admin_0_breakaway_disputed_areas.geojson`

interface DisputedProperties {
  BRK_NAME: string
}

interface Disputes {
  areas?: string[]
  countries?: string[]
}

interface CountryProperties {
  TYPE: string
  ADMIN: string
  SOVEREIGNT: string
  NAME_EN: string
  ISO_A2_EH: string
  LABEL_X: number
  LABEL_Y: number
}

/** What differs from the default for a country. */
interface NameOverride {
  label?: string
  the?: boolean
  /** Asked as "Where are …?". */
  plural?: boolean
  name?: string
  wiki?: string
  flagWiki?: string
  id?: string
  at?: LatLon
}

/** Why a country is asked as a point rather than painted. */
enum PointReason {
  SMALL = "SMALL",
  SCATTERED = "SCATTERED"
}

interface Border {
  flag: string
  rings: number[][]
  near?: number
}
/** Wider island chaining for a country in two halves: East Malaysia is 600 km from the peninsula. */
const CHAIN_KM_FOR: Record<string, number> = { Malaysia: 800 }

/** Painted with all of its land, however far-flung: Alaska and Hawaii are as much the country as the rest. */
const PAINTED_WHOLE = new Set(["United States of America"])

// Not UN members, and each wholly inside a disputed area: left out.
const LEFT_OUT = new Set(["Northern Cyprus", "Somaliland", "Taiwan", "Kosovo"])

/**
 * The land each country holds or claims that another holds or claims too:
 * Natural Earth's breakaway and disputed areas by BRK_NAME, and countries by
 * ADMIN. Paint there neither scores nor costs, whichever border a player has
 * in mind.
 */
const KASHMIR = ["Jammu and Kashmir", "Gilgit-Baltistan", "Siachen Glacier", "Junagadh and Manavadar"]
const CHINA_INDIA = [
  "Arunachal Pradesh",
  "Tirpani Valleys",
  "Bara Hotii Valleys",
  "Demchok",
  "Samdu Valleys",
  "Aksai Chin",
  "Shaksam Valley"
]
const DISPUTED: Record<string, Disputes> = {
  China: { areas: CHINA_INDIA, countries: ["Taiwan"] },
  India: { areas: [...CHINA_INDIA, ...KASHMIR] },
  Pakistan: { areas: KASHMIR },
  Israel: { areas: ["Golan Heights"], countries: ["Palestine"] },
  Morocco: { areas: ["W. Sahara"], countries: ["Western Sahara"] },
  "Republic of Serbia": { countries: ["Kosovo"] },
  Somalia: { countries: ["Somaliland"] },
  Ukraine: { areas: ["Crimea", "Donetsk People's Republic", "Luhansk People's Republic"] },
  Cyprus: { countries: ["Northern Cyprus"] }
}

// Overrides by Natural Earth ADMIN name. label: shown after the reveal
// (default NAME_EN); the: prompts say "the Netherlands"; plural: "Where are"; name: what the
// prompt calls it, where the outline is only part of the country; wiki:
// English Wikipedia title (default the label); flagWiki: the title of the
// article on its flag, linked from a flag round (default "Flag of" the
// label); id: kept from before flags.
const NAMES: Record<string, NameOverride> = {
  "United Kingdom": { the: true, id: "uk-region" },
  "Democratic Republic of the Congo": { the: true, id: "drc-region" },
  "Republic of the Congo": { the: true },
  "United States of America": { label: "United States", the: true, wiki: "United States", id: "usa-region" },
  Ireland: { wiki: "Republic of Ireland" },
  Georgia: { wiki: "Georgia (country)", flagWiki: "Flag of Georgia (country)" },
  China: { label: "China", wiki: "China" },
  Vatican: { label: "Vatican City", wiki: "Vatican City" },
  // Natural Earth labels it on Kiritimati, 3,300 km from the capital.
  Kiribati: { at: { lat: 1.3291, lon: 172.979 } },
  "East Timor": { label: "Timor-Leste" },
  Czechia: { label: "Czech Republic", the: true },
  Netherlands: { the: true },
  Philippines: { the: true },
  "The Bahamas": { label: "The Bahamas", the: true },
  Gambia: { label: "The Gambia", the: true },
  "Central African Republic": { the: true },
  "Dominican Republic": { the: true },
  "United Arab Emirates": { the: true },
  Maldives: { the: true },
  "Marshall Islands": { the: true, plural: true },
  "Solomon Islands": { the: true },
  Comoros: { the: true },
  Seychelles: { the: true, plural: true },
  "Federated States of Micronesia": { the: true },
  // The outline leaves out the overseas regions (French Guiana, Réunion and the rest).
  France: { name: "European France" }
}

/**
 * A point country's tolerance, km, by place id: how hard it is to find, set
 * by hand for a UK player as the place names are (tens of km near home, up to
 * 1,000 in the Pacific). Never under the tolerance its size gives.
 */
const POINT_TOLERANCE_KM: Record<string, number> = {
  "vatican-city": 60,
  monaco: 60,
  luxembourg: 60,
  andorra: 80,
  liechtenstein: 80,
  "san-marino": 80,
  malta: 100,
  bahrain: 200,
  singapore: 250,
  barbados: 300,
  "antigua-and-barbuda": 300,
  dominica: 300,
  grenada: 300,
  "saint-kitts-and-nevis": 300,
  "saint-lucia": 300,
  maldives: 400,
  mauritius: 500,
  seychelles: 500,
  nauru: 800,
  palau: 800,
  tuvalu: 800,
  "federated-states-of-micronesia": 1000,
  kiribati: 1000,
  "marshall-islands": 1000
}

const BORDER_SIMPLIFY_DEG = 0.05
const BORDER_MIN_KM2 = 50
/**
 * Parts of a country that the reveal names no country for, rather than take
 * a side (a polygon wholly inside one of these boxes, [west, south, east,
 * north]): Crimea, drawn with Russia in Natural Earth.
 */
const BORDER_LEFT_OUT: Record<string, Box[]> = { Russia: [[32, 44, 37, 46.5]] }
/**
 * Natural Earth's Morocco includes the part of Western Sahara it controls:
 * everything south of the border, 27°40′N, names no country either.
 */
const BORDER_NONE_SOUTH_OF: Record<string, number> = { Morocco: 27 + 40 / 60 }

/** A ring clipped to the part south of a parallel (Sutherland-Hodgman against one edge). */
const southOf = (ring: Ring, lat0: number): Ring | undefined => {
  const out: Ring = []
  for (let i = 0; i < ring.length - 1; i++) {
    const [from, to] = [ring[i]!, ring[i + 1]!]
    if (from[1] <= lat0) out.push(from)
    if (from[1] <= lat0 !== to[1] <= lat0) {
      const fraction = (lat0 - from[1]) / (to[1] - from[1])
      out.push([from[0] + fraction * (to[0] - from[0]), lat0])
    }
  }
  return out.length >= 3 ? [...out, out[0]!] : undefined
}
const inBoxes =
  (admin: string) =>
  (polygon: Polygon): boolean =>
    (BORDER_LEFT_OUT[admin] ?? []).some(([west, south, east, north]) =>
      polygon[0]!.every(([lon, lat]) => lon >= west && lon <= east && lat >= south && lat <= north)
    )

/** Polygons' rings for borders.json, delta-encoded in hundredths of a degree. */
const borderRings = (polygons: MultiPolygon): number[][] =>
  polygons
    .filter((polygon) => ringAreaKm2(polygon[0]!) >= BORDER_MIN_KM2)
    .flatMap((polygon) =>
      polygon.map((ring) => simplifyRing(ring, BORDER_SIMPLIFY_DEG)).filter((ring) => ring !== undefined)
    )
    .map((ring) => {
      let x = 0,
        y = 0
      return ring.flatMap(([lon, lat]) => {
        const [X, Y] = [Math.round(lon * 100), Math.round(lat * 100)]
        const step = [X - x, Y - y]
        ;[x, y] = [X, Y]
        return step
      })
    })

const readFeatures = async <Properties>(path: string | undefined, url: string): Promise<Feature<Properties>[]> =>
  parseFeatures<Properties>(path ? readFileSync(path, "utf8") : await (await fetch(url)).text())
const features = await readFeatures<CountryProperties>(process.argv[2], NE_URL)
const disputedFeatures = await readFeatures<DisputedProperties>(process.argv[3], NE_DISPUTED_URL)

/** The disputed land of a country in DISPUTED, as one MultiPolygon. */
const disputedLand = ({ areas = [], countries = [] }: Disputes): MultiPolygon => {
  const [first = [], ...rest] = [
    ...areas.map((name) => {
      const feature = disputedFeatures.find((candidate) => candidate.properties.BRK_NAME === name)
      if (!feature) throw new Error(`no disputed area named ${name}`)
      return polygonsOf(feature.geometry)
    }),
    ...countries.map((admin) => {
      const feature = features.find((candidate) => candidate.properties.ADMIN === admin)
      if (!feature) throw new Error(`no country named ${admin}`)
      return polygonsOf(feature.geometry)
    })
  ]
  return polygonClipping.union(first, ...rest)
}

const countries = features.filter((feature) => {
  const properties = feature.properties
  return (
    ["Sovereign country", "Country", "Sovereignty", "Disputed"].includes(properties.TYPE) &&
    properties.ADMIN === properties.SOVEREIGNT &&
    !LEFT_OUT.has(properties.ADMIN)
  )
})

const countryRounds: StoredQuestion[] = []
const flags: StoredQuestion[] = []
const places: StoredPlace[] = []
const outlines: Outlines = {}
const borders: Border[] = []
const none = borderRings(
  features
    .filter((feature) => feature.properties.TYPE === "Indeterminate" && feature.properties.ADMIN !== "Antarctica")
    .flatMap((feature) => polygonsOf(feature.geometry))
)
for (const feature of countries.sort((a, b) => a.properties.ADMIN.localeCompare(b.properties.ADMIN))) {
  const properties = feature.properties
  const names = NAMES[properties.ADMIN] ?? {}
  const label = names.label ?? properties.NAME_EN
  const name = names.name ?? (names.the ? `the ${label.replace(/^The /, "")}` : label)
  const wiki = names.wiki ?? label
  const flagWiki = names.flagWiki ?? `Flag of ${names.the ? "the " : ""}${label.replace(/^The /, "")}`
  const flag = properties.ISO_A2_EH.toLowerCase()
  if (!/^[a-z]{2}$/.test(flag)) throw new Error(`no ISO code for ${properties.ADMIN}`)
  const all = polygonsOf(feature.geometry)
  const area = all.reduce((sum, polygon) => sum + polygonAreaKm2(polygon), 0)
  none.push(...borderRings(all.filter(inBoxes(properties.ADMIN))))
  const south = BORDER_NONE_SOUTH_OF[properties.ADMIN]
  if (south !== undefined)
    none.push(
      ...borderRings(
        all.flatMap((polygon): Polygon[] => {
          const ring = southOf(polygon[0]!, south)
          return ring ? [[ring]] : []
        })
      )
    )
  const border: Border = { flag, rings: borderRings(all.filter((polygon) => !inBoxes(properties.ADMIN)(polygon))) }
  borders.push(border)
  const kept = area >= POINT_BELOW_KM2 ? keptParts(feature.geometry, CHAIN_KM_FOR[properties.ADMIN]) : []
  const keptShare = kept.length > 0 ? kept.reduce((sum, polygon) => sum + polygonAreaKm2(polygon), 0) / area : 0
  const why: PointReason | undefined =
    area < POINT_BELOW_KM2 ? PointReason.SMALL : keptShare < MIN_KEPT_SHARE ? PointReason.SCATTERED : undefined
  // A small country spread over islands, or long, is painted all the same.
  const spread = why === PointReason.SMALL ? spreadLand(all) : undefined

  const place: StoredPlace = { id: slug(label), label, wiki, flag: { code: flag, wiki: flagWiki } }
  places.push(place)
  const id = names.id ?? `${slug(label)}-region`

  let answer: StoredQuestion["answer"]
  if (!why) {
    const disputes = DISPUTED[properties.ADMIN]
    const disputed = disputes ? disputedLand(disputes) : undefined
    const land = PAINTED_WHOLE.has(properties.ADMIN) ? all : kept
    const undisputed = disputed ? polygonClipping.difference(land, disputed) : land
    const cells = undisputed.flatMap((polygon) => cellsOf(polygon, 6))
    outlines[id] = simplified(undisputed)
    place.area = {
      outline: id,
      centre: centroid(cells),
      tolerance: regionToleranceKm(areaOf(cells)),
      surface: Surface.LAND
    }
    if (disputed) {
      place.area.disputed = `${id}-disputed`
      outlines[place.area.disputed] = simplified(disputed)
    }
    answer = { type: AnswerType.AREA }
    console.log(
      `${label}: painted, ${land.length} part(s), ${Math.round(100 * keptShare)}% of its land kept, tolerance ${place.area.tolerance} km`
    )
  } else if (spread) {
    outlines[id] = simplified(all)
    place.area = { outline: id, centre: spread.centre, tolerance: spread.tolerance, surface: Surface.LAND }
    border.near = spread.tolerance
    answer = { type: AnswerType.AREA }
    console.log(
      `${label}: painted (${why}), ${Math.round(area)} km², spread ${Math.round(spread.reach)} km, tolerance ${spread.tolerance} km`
    )
  } else {
    // Asked on land near the label point: a centroid could fall in the sea between islands.
    const at = names.at ?? islandAnswer(properties, all)
    const reach = Math.max(...all.flatMap((polygon) => polygon[0]!.map((point) => distanceKm([at.lon, at.lat], point))))
    const near = pointToleranceKm(area, reach, true)
    const handSet = POINT_TOLERANCE_KM[place.id]
    if (handSet === undefined) throw new Error(`${label} is asked as a point: give it a POINT_TOLERANCE_KM`)
    const tolerance = Math.max(handSet, near)
    place.at = at
    border.near = near
    answer = { type: AnswerType.POINT, tolerance }
    console.log(
      `${label}: point (${why}), ${Math.round(area)} km², spread ${Math.round(reach)} km, tolerance ${tolerance} km (near ${near} km)`
    )
  }

  const prompt =
    answer.type === AnswerType.AREA ? `Paint the whole of ${name}` : `Where ${names.plural ? "are" : "is"} ${name}?`
  countryRounds.push({ id, type: QuestionType.COUNTRY, place: place.id, clue: { type: ClueType.NAME, prompt }, answer })
  flags.push({ id: `flag-${flag}`, type: QuestionType.FLAG, place: place.id, clue: { type: ClueType.FLAG }, answer })
}

writeQuestions([QuestionType.COUNTRY, QuestionType.FLAG], [...countryRounds, ...flags], places, outlines)
const bordersJson = JSON.stringify({ countries: borders, none })
writeFileSync(new URL("../borders.json", import.meta.url), bordersJson + "\n")
console.log(`wrote ${borders.length} to borders.json, ${Math.round(bordersJson.length / 1024)} KB`)
