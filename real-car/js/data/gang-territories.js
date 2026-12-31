/* Real Car — the two neighbourhood crews (pure data, both of them invented).
 *
 * RC.data.gangTerritories = {
 *   crews: [{ id, name, looks: [...], spots: [{ x, z, heading }] }],
 *   boundaries: [{ x, z, heading }]    where either crew may turn up
 * }
 *
 * A look is { model, coat, trousers, skin }; a member is made with
 *   var figure = RC.models.characters.pedestrian(look.model);
 *   RC.pedestrians.dress(figure, look);
 * The colour tells the crew: the Herons wear teal over sand, the Foxes
 * orange and rust over black.
 *
 * Meters, north = -Z, heading as elsewhere (forward is -sin h, -cos h). Every
 * spot is open lawn about 14 m in from two streets, with room for a handful
 * of people, and looks towards the nearest corner. The Herons keep the
 * north-west of town, the Foxes the south-east.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.gangTerritories = {
  crews: [
    {
      id: 'herons',
      name: 'Mill Street Herons',
      looks: [
        { model: 0, coat: 0x1593a5, trousers: 0xb3a684, skin: 0xe8b98a },
        { model: 1, coat: 0x0f6f86, trousers: 0xc4b896, skin: 0x8d5a3b },
        { model: 1, coat: 0x35b3b8, trousers: 0x9a8e70, skin: 0xf0d0b0 },
        { model: 0, coat: 0x0b5e68, trousers: 0xc4b896, skin: 0x6f4a2f },
        { model: 1, coat: 0x1593a5, trousers: 0xb3a684, skin: 0xc98e62 }
      ],
      spots: [
        { x: -386, z: -386, heading: Math.PI / 4 },
        { x: -314, z: -386, heading: -Math.PI / 4 }
      ]
    },
    {
      id: 'foxes',
      name: 'Kiln Yard Foxes',
      looks: [
        { model: 1, coat: 0xe0701b, trousers: 0x1c1c20, skin: 0xf2c9a0 },
        { model: 0, coat: 0xb23f1c, trousers: 0x242428, skin: 0xa9714b },
        { model: 0, coat: 0xf29422, trousers: 0x1c1c20, skin: 0x7a4f33 },
        { model: 1, coat: 0x8f2f18, trousers: 0x2c2826, skin: 0xe0ac7e },
        { model: 0, coat: 0xe0701b, trousers: 0x242428, skin: 0x8d5a3b }
      ],
      spots: [
        { x: -186, z: -186, heading: Math.PI / 4 },
        { x: -186, z: -114, heading: 3 * Math.PI / 4 }
      ]
    }
  ],
  boundaries: [
    { x: -314, z: -214, heading: -3 * Math.PI / 4 },
    { x: -186, z: -314, heading: 3 * Math.PI / 4 }
  ]
};
