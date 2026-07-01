<sub>*Hero made by [@ybouane](https://x.com/ybouane).*</sub>
<p align="center">
  <img src="https://crazygl.com/heroes/hero-touch-sparkle-grid/banner-full.png" alt="Touch Sparkle Grid" width="640">
</p>

# @crazygl/hero-touch-sparkle-grid

A dark perspective grid floor receding into the distance. Pointer movement emits glowing magenta-pink and cyan sparkle particles that drift, fade, and die — a soft halo glows where the cursor rests.

## Demo
[Touch Sparkle Grid](https://crazygl.com/hero/touch-sparkle-grid)

## Install

```bash
npm install @crazygl/hero-touch-sparkle-grid
```

## Usage

```tsx
import TouchSparkleGrid from '@crazygl/hero-touch-sparkle-grid';

export default function Hero() {
  return (
    <TouchSparkleGrid
      heading="Touch the grid."
      sparkleRate={2}
      colorA="#ff3eb5"
      colorB="#3effff"
    />
  );
}
```

## Notable controls

- **Sparkle rate** (`0.5`–`4`, sweet spot `~2`) — sparks emitted per unit of pointer travel; higher makes denser, more lavish trails.
- **Sparkle lifetime** (`0.4`–`2.5s`, default `1.2`) — how long embers linger before fading; longer leaves a glowing wake.
- **Perspective depth** (`0.4`–`1.6`) — how far the floor recedes; larger pushes the vanishing point deeper for a more dramatic stage.
- **Horizon fade** (`0`–`1`, default `0.85`) — how quickly the grid dissolves into the dark; high values sell the depth.
- **Halo intensity** (`0`–`3`) — brightness of the glow under the cursor; set to `0` to remove it entirely.



This hero is part of [CrazyGL](https://crazygl.com), a collection of production-ready WebGL, canvas, 3D, and typography effects. Every CrazyGL hero ships with an agent-ready `SKILL.md` file that helps developers and coding agents adapt the effect into custom landing pages and interactive experiences.
