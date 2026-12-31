/* Real Car — traffic routes data (data file, plan.md addendum 4).
 *
 * RC.data.routes = {
 *   spawns: [ { nodeId, vehicleType, area } ],
 *   densities: { city, country, highway },
 *   ambulanceRoute: [ nodeIds ],
 *   policePursuit: { spawnAnchors: [ nodeIds ], loops: [ [ nodeIds ] ] }
 * }
 *
 * Pure data, classic script, self-registers on window.RC. No THREE, no DOM.
 * Units meters; north = -Z, east = +X (map-layout.md section 1). Graph:
 * RC.data.graph (js/data/map-graph.js); POIs: RC.data.pois (js/data/pois.js).
 * Read by the traffic, missions and police modules.
 *
 * spawns — where ambient vehicles enter the road graph, derived from the
 * map areas (map-layout.md v2):
 * - city: the four city exits to the country named in map section 3
 *   (Main St east C35, North St east C15, South St east C55, Central Ave
 *   south C53) — vehicles drive into the grid from the country.
 * - country: the interchange country sides (N4 north, N17 south, map
 *   section 5), the airport turnaround N24 (map sections 3/8) and the
 *   north end of the x=100 road N5 (edge C15-N5).
 * - highway: the interchange highway nodes H2 (z=-300) and H4 (z=300)
 *   (map sections 3/5), inside the playable extent. The map-edge ends
 *   H1/H5 are routing endpoints only: they sit beyond the "road closed"
 *   barriers at z=-570/+570 and outside the +/-580 playable extent
 *   (map section 1), so no spawns there.
 * - emergency: the ambulance is based at the hospital driveway edge
 *   C33-C34 (node C34; mission-texts.md puts Dispatch at the hospital),
 *   with further starting points at three corners of the city grid (C51
 *   southwest, C11 northwest, C15 northeast) so a dispatch request still
 *   has an out-of-sight spawn when the player can see the hospital; one
 *   corner alone can be in the same view as it. The firetruck spawn at
 *   node C44 (4th Ave & South St) is an honest derivation choice, not
 *   doc-grounded: no fire-station, depot or warehouse POI exists in any
 *   canonical doc — move this spawn if the world places a service base.
 *   A second firetruck starting point at node C41 (1st Ave & Main St,
 *   the west side opposite C44) mirrors the ambulance pattern so a
 *   fire far from C44 still gets an engine when C44 is in view.
 *   A third firetruck starting point at node C13 (Central Ave & North
 *   St, the middle of the north edge, on the arterial) covers the
 *   north: from the north edge looking south into the city both
 *   southern points can be in view at once, and the engine then
 *   starts behind the player.
 * vehicleType is one of the RC.models.vehicles types: sedan, van,
 * ambulance, firetruck. No cruiser spawns: police vehicles are spawned
 * by the police module, not by ambient traffic.
 * area matches the node's class in RC.data.graph (node.class carries the
 * area: city / country / highway / ramp).
 *
 * densities — target simultaneous ambient vehicles per area (counts),
 * starting points for the traffic module to tune: enough to feel alive
 * on city streets and the highway, fewer in the country.
 *
 * ambulanceRoute — the Ambulance Escort route (mission-texts.md:
 * hospital -> clinic, one way), transcribed verbatim from the pinned
 * sequence in map-layout.md v2 section 10. The map pins the route; it
 * is not a computed shortest path. Node ids in drive order. The POI
 * markers sit mid-edge, so the driven route is: start at the hospital
 * marker (-250,-308) on edge C33-C34, west on Main St — first node
 * C33; ... ; last node N2, then the final leg north on edge N2-N5 to
 * the clinic marker (96,-450), where the ambulance stops (success =
 * player AND ambulance inside the clinic marker). About 2.2 km, city
 * then country. All edges on this route are two-way; the one-way ramps
 * are not used.
 *
 * policePursuit — pursuit geometry for the police module, derived
 * deterministically from RC.data.graph (same graph, same block):
 * - spawnAnchors: where cruisers enter the graph. Every city-class
 *   node on the grid perimeter — a city node whose x or z is the min
 *   or max among city nodes, i.e. the outer ring of the 5x5 grid — in
 *   graph declaration order, then the playable highway nodes H2
 *   (z=-300), H3 (z=0) and H4 (z=+300), then every country-class node
 *   in graph declaration order (N1..N24). H1/H5 are excluded: they sit
 *   beyond the road-closed barriers (see spawns above). The country
 *   nodes and H3 were added so a cruiser that starts far from a player
 *   deep in the country or beside the highway can still route to him
 *   before the wanted stars decay; the city ring alone left those
 *   players out of reach of every spawn point.
 * - loops: cycles a cruiser can drive repeatedly while pursuing, each
 *   an ordered list of node ids in drive order; the last node connects
 *   back to the first. Every consecutive pair (including the closing
 *   pair) is an edge of RC.data.graph, one-way edges only in their
 *   allowed direction:
 *   [0] cityPerimeter — the outer ring of the city grid (North St,
 *       5th Ave, South St, 1st Ave), street-class edges only, 1600 m;
 *   [1] cityArterials — interior rectangle: Central Ave (arterial)
 *       between North St and South St, back along 4th Ave, city-class
 *       edges;
 *   [2] highwayInterchange — H2-H3-H4 on the highway, off at the south
 *       ramp RS1, back through the country connector N17-N19-N23-N4
 *       and up the north ramp RN2 to H2; covers highway-class edges
 *       plus the one-way ramps, all inside the playable extent.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.routes = {
  spawns: [
    { nodeId: 'C35', vehicleType: 'sedan', area: 'city' },
    { nodeId: 'C15', vehicleType: 'sedan', area: 'city' },
    { nodeId: 'C55', vehicleType: 'van', area: 'city' },
    { nodeId: 'C53', vehicleType: 'sedan', area: 'city' },
    { nodeId: 'N4', vehicleType: 'sedan', area: 'country' },
    { nodeId: 'N17', vehicleType: 'van', area: 'country' },
    { nodeId: 'N24', vehicleType: 'sedan', area: 'country' },
    { nodeId: 'N5', vehicleType: 'van', area: 'country' },
    { nodeId: 'H2', vehicleType: 'sedan', area: 'highway' },
    { nodeId: 'H4', vehicleType: 'van', area: 'highway' },
    { nodeId: 'C34', vehicleType: 'ambulance', area: 'city' },
    { nodeId: 'C51', vehicleType: 'ambulance', area: 'city' },
    { nodeId: 'C11', vehicleType: 'ambulance', area: 'city' },
    { nodeId: 'C15', vehicleType: 'ambulance', area: 'city' },
    { nodeId: 'C44', vehicleType: 'firetruck', area: 'city' },
    { nodeId: 'C41', vehicleType: 'firetruck', area: 'city' },
    { nodeId: 'C13', vehicleType: 'firetruck', area: 'city' }
  ],
  densities: { city: 6, country: 2, highway: 4 },
  ambulanceRoute: ['C33', 'C32', 'C31', 'C41', 'C51', 'C52', 'C53', 'N9', 'N10', 'N20', 'N21', 'N22', 'N7', 'N6', 'N2'],
  policePursuit: {
    spawnAnchors: ['C11', 'C12', 'C13', 'C14', 'C15', 'C21', 'C25', 'C31', 'C35',
      'C41', 'C45', 'C51', 'C52', 'C53', 'C54', 'C55', 'H2', 'H3', 'H4',
      'N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'N10', 'N11',
      'N12', 'N13', 'N14', 'N15', 'N16', 'N17', 'N18', 'N19', 'N20', 'N21',
      'N22', 'N23', 'N24'],
    loops: [
      ['C11', 'C12', 'C13', 'C14', 'C15', 'C25', 'C35', 'C45', 'C55', 'C54',
        'C53', 'C52', 'C51', 'C41', 'C31', 'C21'],
      ['C13', 'C23', 'C33', 'C43', 'C53', 'C54', 'C44', 'C34', 'C24', 'C14'],
      ['H2', 'H3', 'H4', 'RS1', 'N17', 'N19', 'N23', 'N4', 'RN2']
    ]
  }
};
