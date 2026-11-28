{
  description = "Aero, a look for rox and its renderer drawn in Three.js";

  # The same nixpkgs pins as rox-three's, Ember's and rox's flakes, so little or nothing
  # new downloads.
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    # nixpkgs 26.11 dropped x86_64-darwin and refuses to evaluate for it.
    nixpkgs-x86_64-darwin.url = "github:NixOS/nixpkgs/nixpkgs-26.05-darwin";
  };

  outputs =
    { nixpkgs, nixpkgs-x86_64-darwin, ... }:
    let
      lib = nixpkgs.lib;
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      pkgsFor =
        system:
        (if system == "x86_64-darwin" then nixpkgs-x86_64-darwin else nixpkgs).legacyPackages.${system};
      forEachSystem = f: lib.genAttrs systems (system: f (pkgsFor system));
    in
    {
      devShells = forEachSystem (pkgs: {
        default = pkgs.mkShell {
          # Deno runs the renderer and the build. ffmpeg decodes the preview's
          # audio and makes clips and test audio, and Python writes the look
          # and runs rox's stand-in host.
          packages = [
            pkgs.deno
            pkgs.ffmpeg
            pkgs.python3
          ];

          # Deno's WebGPU dlopens the Vulkan loader, which NixOS keeps off
          # every default library path.
          env = lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
            LD_LIBRARY_PATH = lib.makeLibraryPath [ pkgs.vulkan-loader ];
          };
        };
      });
    };
}
