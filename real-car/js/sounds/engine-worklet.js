/* Real Car — js/sounds/engine-worklet.js: engine-cycle.js on the audio
 * thread, as the processor 'rc-engine'. Outputs: tail pipe, intake, block.
 * Messages are engine-cycle's own { spec, controls }, and { stop }. */
/* global registerProcessor, AudioWorkletProcessor, sampleRate, RC */
registerProcessor('rc-engine', class extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.engine = RC.engineCycle.create(sampleRate);
    this.engine.receive(options.processorOptions || {});
    this.stopped = false;
    this.port.onmessage = e => {
      if (e.data.stop) this.stopped = true;
      else this.engine.receive(e.data);
    };
  }

  process(inputs, outputs) {
    if (this.stopped) return false;
    this.engine.render(outputs[0][0], outputs[1][0], outputs[2][0], outputs[0][0].length);
    return true;
  }
});
