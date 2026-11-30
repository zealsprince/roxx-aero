export interface Shot {
  readonly at: number;
  readonly palette?: string;
  readonly size?: string;
  readonly audio?: string;
  readonly start?: number;
  readonly cover?: string;
  readonly pointer?: string;
  readonly settings?: Readonly<Record<string, string | number | boolean>>;
}

export interface Preview {
  readonly file: string;
  readonly caption?: string;
  readonly theme?: "light" | "dark";
  readonly shot?: Shot;
}
