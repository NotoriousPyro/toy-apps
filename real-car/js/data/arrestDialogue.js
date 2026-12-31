/* Real Car — arrest dialogue lines.
 *
 * RC.data.arrestDialogue = { beats, lines }
 *
 * The spoken lines of a police bust, beat by beat, as plain text ready to
 * wire into the arrest sequence. Text only - no voice acting. Canon:
 * arrest-dialogue.md (the beat-by-beat design with stable ids); every line
 * id there is an entry in `lines` below, verbatim.
 *
 * Pure data, classic script, self-registers on window.RC. No THREE, no DOM.
 *
 * Format per line: a stable id, the speaker (OFFICER or PLAYER), and the
 * line. Lines show one at a time as a short subtitle. PLAYER lines are the
 * player character's spoken answers.
 *
 * Beats run in order; `beats` lists the line ids of each beat in play
 * order. Wiring rules from the canon doc:
 * - A compliant player hears approach, orderOut and busted only.
 * - Staying seated is not resistance: the officer opens the door and pulls
 *   the player out (pullOut), and never shoots.
 * - Only driving off (flee) or fighting back (resist) leads to the final
 *   warning and the shot. Before any shot after a flee, the final warning
 *   arrest.resist.3 plays - fleeing has no warning line of its own.
 * - The on-foot variant reuses the resist and shot beats unchanged; the
 *   busted line ends the sequence either way.
 * - The wiring chooses which optional lines play.
 * - The Busted screen that ends the sequence keeps its own canon text (see
 *   ui-texts.md) - it is not repeated here.
 *
 * The parenthetical cue on a canon line (complies, refuses, fights, pulling
 * him out, shouting as he fires, hit-yields) says when the wiring plays
 * that line; each cue is kept as a comment on its entry below.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.arrestDialogue = {
  /* Beat membership: the line ids of each beat in play order. */
  beats: {
    approach: ['arrest.approach.1', 'arrest.approach.2'],
    orderOut: ['arrest.orderOut.1', 'arrest.orderOut.2', 'arrest.orderOut.3'],
    pullOut: ['arrest.pullOut.1', 'arrest.pullOut.2', 'arrest.pullOut.3', 'arrest.pullOut.4'],
    resist: ['arrest.resist.1', 'arrest.resist.2', 'arrest.resist.3'],
    flee: ['arrest.flee.1'],
    shot: ['arrest.shot.1', 'arrest.shot.2'],
    busted: ['arrest.busted.1'],
    approachFoot: ['arrest.foot.1', 'arrest.foot.2'],
    grabFoot: ['arrest.foot.3', 'arrest.foot.4']
  },

  /* Every line id from the canon doc, verbatim. speaker is OFFICER or
     PLAYER (the player character's spoken answers). */
  lines: {
    /* approach - the cruiser stops, the officer gets out and walks up */
    'arrest.approach.1': { speaker: 'OFFICER', text: "Pull over and stop the engine." },
    'arrest.approach.2': { speaker: 'OFFICER', text: "Stay in the car. Hands where I can see them." },

    /* orderOut - the officer opens the driver door */
    'arrest.orderOut.1': { speaker: 'OFFICER', text: "Step out of the car. Slowly." },
    'arrest.orderOut.2': { speaker: 'OFFICER', text: "Hands on the roof. Turn around." },
    'arrest.orderOut.3': { speaker: 'PLAYER', text: "Okay. I'm getting out." }, // complies

    /* pullOut - the player stays seated and the officer pulls him out */
    'arrest.pullOut.1': { speaker: 'OFFICER', text: "I said step out. Now." },
    'arrest.pullOut.2': { speaker: 'PLAYER', text: "I didn't do anything wrong." }, // refuses
    'arrest.pullOut.3': { speaker: 'OFFICER', text: "Out of the car. Do not make me ask again." },
    'arrest.pullOut.4': { speaker: 'OFFICER', text: "Hands behind your back. You are being detained." }, // pulling him out

    /* resist - the player fights back */
    'arrest.resist.1': { speaker: 'OFFICER', text: "Stop resisting!" },
    'arrest.resist.2': { speaker: 'PLAYER', text: "Get off me!" }, // fights
    'arrest.resist.3': { speaker: 'OFFICER', text: "Final warning. Stop now." },

    /* flee - the player drives off instead of stopping. Before any shot
       after a flee, the final warning arrest.resist.3 plays; fleeing has
       no warning line of its own. */
    'arrest.flee.1': { speaker: 'OFFICER', text: "Stop the car! Turn off the engine!" },

    /* shot - the officer shoots, only after the final warning */
    'arrest.shot.1': { speaker: 'OFFICER', text: "Stay down!" }, // shouting as he fires
    'arrest.shot.2': { speaker: 'PLAYER', text: "Okay! Okay, I give up!" }, // hit, yields

    /* busted - the arrest is complete; then the Busted screen takes over
       (canon text in ui-texts.md, not repeated here) */
    'arrest.busted.1': { speaker: 'OFFICER', text: "You are under arrest. Stay right there." },

    /* approachFoot - the officer reaches the player (on-foot bust) */
    'arrest.foot.1': { speaker: 'OFFICER', text: "Stop right there. Do not run." },
    'arrest.foot.2': { speaker: 'OFFICER', text: "Hands where I can see them. Turn around." },

    /* grabFoot - the officer takes hold of the player. Fighting back on
       foot uses the resist and shot beats above, unchanged. */
    'arrest.foot.3': { speaker: 'OFFICER', text: "You are coming with me." },
    'arrest.foot.4': { speaker: 'PLAYER', text: "Okay. Okay." } // complies
  }
};
