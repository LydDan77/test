Real responses from Open-Meteo's geocoding service, captured 2026-11-26 for
`research/live-data.md` section 2 and copied here unchanged so the tests do not
depend on the network.

| File | Request |
| --- | --- |
| `open-meteo-geocoding-lisbon.json` | `/v1/search?name=Lisbon&count=5&language=en&format=json` |
| `open-meteo-geocoding-springfield-us.json` | `/v1/search?name=Springfield&count=5&language=en&format=json&countryCode=US` |
| `open-meteo-geocoding-qualifier-springfield-il.json` | `/v1/search?name=Springfield%2C%20IL&count=3&language=en&format=json` |
| `open-meteo-geocoding-postal-60601.json` | `/v1/search?name=60601&count=3&countryCode=US` |
| `open-meteo-geocoding-duluth.json` | `/v1/search?name=duluth&count=10&language=en&format=json` (captured 2026-11-29: five towns, a playground, a dam and an airport) |
| `open-meteo-geocoding-st-paul.json` | `/v1/search?name=st%20paul&count=10&language=en&format=json` (captured 2026-11-29: only names that begin "St Paul") |
| `open-meteo-geocoding-saint-paul.json` | `/v1/search?name=saint%20paul&count=10&language=en&format=json` (captured 2026-11-29: Saint Paul, Minnesota first) |
| `open-meteo-geocoding-empty.json` | `/v1/search?name=zzzzqqqxj&count=5&language=en&format=json` (no match: HTTP 200 with no `results` key) |

Location data based on GeoNames (CC BY 4.0), via Open-Meteo.
