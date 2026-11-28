// A visual's previews as its manifest declares them: the pictures rox shows on
// the package's Renderers row, on its enable card and in its viewer, and how
// `deno task shoot` makes each one. The rules they're held to are
// tools/previews.ts, checked when the visual is packaged.

/** How `deno task shoot` makes a preview: the moment and the setting it's drawn in. */
export interface Shot {
  /** Seconds into the music. The built-in piece plays nothing for its first two. */
  readonly at: number;
  /** A palette from the preview's list, `dark` when left out. */
  readonly palette?: string;
  /** WxH, 1280x720 when left out. */
  readonly size?: string;
  /** An audio file, from the folder the task runs in. The built-in piece when left out. */
  readonly audio?: string;
  /** Where in the audio file to start, in seconds. */
  readonly start?: number;
  /** A generated cover's name, or an image file, for a visual that reads the cover. */
  readonly cover?: string;
  /** Pointer gestures before the moment, in the preview's `--pointer` form. */
  readonly pointer?: string;
  /** Settings to draw it with, by key. */
  readonly settings?: Readonly<Record<string, string | number | boolean>>;
}

export interface Preview {
  /** The picture, a path from the visual's own file: PNG, JPEG or WebP. The package names it `previews/<its name>`. */
  readonly file: string;
  /** A line under the picture, at most 120 characters. */
  readonly caption?: string;
  /** The theme it was taken in, so rox shows the one that suits its own. */
  readonly theme?: "light" | "dark";
  /** How `deno task shoot` makes it. A preview without one is a picture the author made some other way. */
  readonly shot?: Shot;
}
