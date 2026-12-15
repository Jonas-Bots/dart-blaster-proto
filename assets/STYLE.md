# Dart Blaster: vector art style guide

The setting is a kid's playroom or toy arena with foam dart blasters, seen straight top-down (orthographic, light coming from the top-left).
Everything is hand-written SVG. No raster images, no embedded <image> tags, and no external fonts (convert text to paths or draw letters as shapes).

## Look
- The style is chunky, soft and toy-like: rounded corners on everything, molded-plastic and foam feel, and a satisfying "toy box" look.
- Outlines: dark ink #1d1b2e, 2.5px at 1x scale, round joins. Sprites use them. Environment objects use them only on their outer silhouette.
- Shading: flat 2-tone or 3-tone, no blurry gradients. Use a lighter top-left rim highlight (a white rim at 25-35% opacity) and a darker bottom-right side.
- Each solid object casts a drop shadow toward the bottom-right, offset (6,8), color #1d1b2e at 25% opacity. The game draws this shadow itself, so don't bake it into the SVG.
- The floor must stay light and low-contrast so dark ink characters and orange darts pop on it.

## Palette (foam + plastic)
- Ink: #1d1b2e
- Foam orange (darts): #ff7a1a, darker #d9530b
- Dart tip red: #ff3b3b
- Sunny yellow: #ffd166
- Sky blue: #4cc9f0
- Royal blue: #4361ee
- Mint: #2ec4b6
- Grass green: #6ac46a
- Cherry red: #ef476f
- Grape: #9b5de5
- Cream floor: #efe3c8, mid #e2d2ae, line #cdb98f
- Cool grey: #8d99ae

## Technical
- 1 world unit = 1 SVG px. A wall tile is 40x40. A player's body radius is 15 (about 30px across).
- Use a viewBox equal to the real size so files can be drawn 1:1 on an HTML canvas with drawImage.
- Tileable textures must be seamless at their edges.
- Keep files small and clean, with no editor metadata.
