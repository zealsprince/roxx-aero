import type * as THREE from "three/webgpu";
import { bloom } from "three/addons/tsl/display/BloomNode.js";

import type { Rox, Three, VisualScene } from "./visual.ts";

const SAMPLES = 4;

type BloomNode = ReturnType<typeof bloom>;

export class Stage {
  readonly visual: VisualScene;
  #renderer: THREE.WebGPURenderer;
  #pipeline: THREE.RenderPipeline;
  #bloom: BloomNode | null = null;
  #noToneMapping: THREE.ToneMapping;

  constructor(three: Three, renderer: THREE.WebGPURenderer, visual: VisualScene) {
    this.visual = visual;
    this.#renderer = renderer;
    this.#noToneMapping = three.NoToneMapping;

    const scenePass = three.TSL.pass(visual.scene, visual.camera, { samples: SAMPLES });
    const colour = scenePass.getTextureNode("output");

    this.#pipeline = new three.RenderPipeline(renderer);
    if (visual.bloom !== undefined) {
      this.#bloom = bloom(colour, visual.bloom.strength, visual.bloom.radius, visual.bloom.threshold);
      this.#pipeline.outputNode = colour.add(this.#bloom);
    } else {
      this.#pipeline.outputNode = colour;
    }
  }

  resize(width: number, height: number): void {
    const aspect = width / height;
    const camera = this.visual.camera as THREE.PerspectiveCamera & THREE.OrthographicCamera;

    if (camera.isPerspectiveCamera) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    } else if (camera.isOrthographicCamera) {
      const half = ((camera.top - camera.bottom) / 2) * aspect;
      const centre = (camera.left + camera.right) / 2;
      camera.left = centre - half;
      camera.right = centre + half;
      camera.updateProjectionMatrix();
    }
  }

  update(rox: Rox, dt: number): void {
    this.visual.orbit?.update(rox, dt);
    this.visual.update?.(dt);
  }

  render(): void {
    const visual = this.visual;
    const renderer = this.#renderer;

    renderer.toneMapping = visual.toneMapping ?? this.#noToneMapping;
    renderer.toneMappingExposure = visual.exposure ?? 1;
    if (this.#bloom !== null && visual.bloom !== undefined) {
      this.#bloom.strength.value = visual.bloom.strength;
      this.#bloom.radius.value = visual.bloom.radius;
      this.#bloom.threshold.value = visual.bloom.threshold;
    }

    visual.orbit?.apply();
    this.#pipeline.render();
    visual.orbit?.restore();
  }
}
