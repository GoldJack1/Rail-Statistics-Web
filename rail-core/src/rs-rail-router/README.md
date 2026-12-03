# RSRailRouter

The Rail Statistics rail router. It finds the quickest way along the railway through some stops, on a
graph built from OpenStreetMap. It uses no outside router and makes no network call when it runs.

## Build the graph

Needs the `osmium` command and a Geofabrik Great Britain extract.

    npm run build-rs-rail-graph -- /path/to/great-britain-latest.osm.pbf

This filters the railway ways, cuts them into edges at junctions, and writes `data/rs-rail-graph.json.gz`
(about 6 MB, around 20 seconds). `RS_RAIL_GRAPH_PATH` names another file. Rebuild it when you want newer map
data. The router notices a rebuilt file and loads it on the next request. If the file's version is not the one the
code reads, the error says so: rebuild the file, and restart the router if it is already running.

## Run it

    npm run rs-rail-router        # on its own, 127.0.0.1:4101 (RS_RAIL_ROUTER_PORT)

The query server mounts the same handler, so a deployed query server answers `POST /api/rs-rail-route` too.
`GET /api/rs-rail-route/status` says whether the graph is built.

## Ask it

    POST /api/rs-rail-route
    { "points": [[lat, lng], …],             2 to 30 stops
      "modes":  ["soft" | "hard", …],        one per stop. Soft when left out.
      "reverse": [true | false, …],          one per stop: may a train reverse here? A soft stop may and an exact one
                                             may not when left out. Say true for a station or platform.
      "profile": "train" | "tram" | "metro" | "all",
      "filters": { "avoidHighspeed", "maxSpeed", "electrifiedOnly", "power": ["25kv", …], "gauge": "1435" } }

The answer has the line (`coordinates`), where each stop was placed (`snapped`), `distanceM`, `durationS`, and
`details` by stretch: `electrified`, `max_speed`, `road_environment`, `railway`, `distance`, `time`. A detail
is a list of `[fromIndex, toIndex, value]` over the line's points.

## How it routes

- A train never turns back on itself. A turn sharper than 110 degrees is not allowed, so a route does not
  reverse on the line or take a branch back the way it came. It reverses only at a stop that allows it, for a
  cost. A station or platform should allow it, as a train does at a terminus or a bay. A stop that does not allow it
  is passed straight through, and a route that has to come back the other way finds a long way round.
- A soft stop is put on the nearest track, or on any track nearly as near if that makes the route better.
  An exact stop is put on the nearest track and passed straight through.
- Trains run on the left. When the graph is built, each edge is measured for how much of it, in each direction, is
  the right-hand track of a pair (another track close beside it on its left and none on its right). That part
  weighs three times as much, so a route crosses to the left-hand track at the first crossover it can. This is
  applied to Great Britain only (`runsOnLeft` in `sides.js`): trains in the French, Belgian and Dutch part of the graph run on the right, so no track there is the wrong side. The side is stored in the graph, so rebuild it to pick up a change. It steers the route and is not counted in the journey time.
- Siding, yard and freight-only track weigh several times more, so a route avoids it unless it must use it.
- Filters close track. A stop that has no track fitting the filters within 300 m is an error, not moved.

## Files

| File | Job |
| --- | --- |
| `way-attributes.js` | What an OpenStreetMap way means: kind, speed, power, gauge, flags |
| `ingest.js` | Reads OpenStreetMap, builds and writes the graph |
| `graph-format.js` | The graph file's name and version. A change to the file's contents bumps the version |
| `graph.js` | The graph in memory: geometry, headings, nearest-track lookup |
| `sides.js` | Which side each track runs on, worked out once when the graph is built |
| `profile.js` | Profiles, filters, and the cost of every edge |
| `router.js` | `RSRailRouter`: the search |
| `rs-rail-route.js` | The request: checks a body, loads the graph, answers |

Tests are in `src/rs-rail-router.test.js`. Map data is © OpenStreetMap contributors (ODbL).
