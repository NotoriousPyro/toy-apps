/* Street encounters in metres, north = -Z. Pick one layout. Each crew has
 * one lane per walker. Follow approach from spawn to the last point, then
 * retreat from there. Civilian escape paths run out along the sidewalks.
 * The boundary holds the original meeting point and heading. */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.crewEncounters = (function () {
  'use strict';

  var boundaries = RC.data.gangTerritories.boundaries;
  function path(points) {
    return points.map(function (p) { return { x: p[0], z: p[1] }; });
  }

  function lane(inbound, outbound) {
    return { approach: path(inbound), retreat: path(outbound) };
  }

  return [
    /* North-west of C43. The Herons round the east end of the house
       at (-325.5, -225.5) and fall back behind its north wall. The
       Foxes come up from the corner and leave along the south curb. */
    {
      id: 'C43-lawn', boundary: boundaries[0],
      herons: [
        lane([[-328, -235], [-319, -234], [-318, -224], [-317, -218]],
          [[-319, -224], [-319, -233], [-332, -234]]),
        lane([[-330, -237], [-316, -236], [-315, -225], [-314, -219]],
          [[-316, -225], [-316, -236], [-330, -237]])
      ],
      foxes: [
        lane([[-310, -207], [-311.5, -209], [-313, -211]],
          [[-317, -210], [-322, -210], [-334, -210]]),
        lane([[-309.5, -211], [-310, -212.5], [-311, -214]],
          [[-316, -212.5], [-325, -212.5], [-331, -212.5]])
      ],
      escape: [
        path([[-309.5, -217], [-309.5, -228], [-309.5, -244]]),
        path([[-320, -207.5], [-332, -207.5], [-346, -207.5]])
      ]
    },

    /* North-east of C34. Face across the lawn instead of down it.
       The Foxes split around the south corner of the house at
       (-175.5, -326.5). Its east wall screens their withdrawal. */
    {
      id: 'C34-corner', boundary: boundaries[1],
      herons: [
        lane([[-191, -337], [-191, -320], [-191, -316.5], [-190, -316]],
          [[-191, -320], [-191, -340]]),
        lane([[-188, -332], [-188, -322], [-189, -319], [-188, -318]],
          [[-188, -324], [-188, -336]])
      ],
      foxes: [
        lane([[-166, -329], [-168, -319], [-175, -318], [-182, -315]],
          [[-174, -319], [-168, -319], [-167, -331]]),
        lane([[-162, -332], [-164, -316], [-176, -313], [-184, -312]],
          [[-173, -314], [-164, -316], [-163, -332]])
      ],
      escape: [
        path([[-193, -317], [-193, -328], [-193, -345]]),
        /* Step inside the streetlight at (-180, -309.5). */
        path([[-187, -309.5], [-182, -310.5], [-178, -310.5], [-158, -309.5]])
      ]
    }
  ];
})();
