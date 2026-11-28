// A visual's scene, drawn through three's render pipeline. The host, the
// headless preview and the browser page all draw this way, so a visual looks
// the same in each: the scene goes through a pass, optional bloom, then
// three's tone mapping and sRGB encoding in the shader.

import type * as THREE from "three/webgpu";
import { bloom } from "three/addons/tsl/display/BloomNode.js";

import type { Rox, Three, VisualScene } from "./visual.ts";

/** Multisampling for the scene's pass. 4 is what WebGPU guarantees. */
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

  /**
   * The camera's aspect, for a size the visual didn't set itself. A
   * perspective camera takes the new aspect. An orthographic one keeps its
   * height and centre and widens or narrows to the picture's shape.
   */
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

  /**
   * Moves the visual on by `dt`, for the frame about to be drawn: its orbit
   * takes the pointer first, so the visual's update can see a drag in hand.
   */
  update(rox: Rox, dt: number): void {
    this.visual.orbit?.update(rox, dt);
    this.visual.update?.(dt);
  }

  /** Draws one frame into the renderer's current render target, or the canvas when there is none. */
  render(): void {
    const visual = this.visual;
    const renderer = this.#renderer;

    // The visual may change these from update, so they're read every frame.
    renderer.toneMapping = visual.toneMapping ?? this.#noToneMapping;
    renderer.toneMappingExposure = visual.exposure ?? 1;
    if (this.#bloom !== null && visual.bloom !== undefined) {
      this.#bloom.strength.value = visual.bloom.strength;
      this.#bloom.radius.value = visual.bloom.radius;
      this.#bloom.threshold.value = visual.bloom.threshold;
    }

    // The orbit turns the camera for the draw alone, so the visual's next
    // update finds it as it left it.
    visual.orbit?.apply();
    this.#pipeline.render();
    visual.orbit?.restore();
  }
}
