import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import CrazyGLWrapper, { useContent, useHeroReady, } from '@crazygl/core';
import metadata from './metadata.json';
import GridStage from './GridStage';
import './style.css';
/* ─────────────────────────────────────────────────────────────────────────
   Touch Sparkle Grid

   Reference: https://viewport-ui.design/posts/309-touch-interaction-made-with-rive/

   Physics statement
     A receding perspective grid floor (procedural fragment shader) acts as
     the stage. Above it sits an additive GPU-instanced particle system —
     a ring buffer of ~1024 spark slots emitted along the pointer's path.

     Particle emission is DISTANCE-driven, not time-driven:
       N_new = floor(travel_distance * sparkleRate / referenceUnit)
     so a fast drag emits a long tail and a slow drag a sparse trickle
     (the skill's "Particle field / galaxy / tunnel" + "Water surface"
     entries both call out distance-based emission for wakes/trails).

     Per particle, per frame:
       p   += v * dt
       v.y += buoyancy * dt          // mild upward drift like an ember
       v   *= drag                   // small velocity decay
       age += dt / lifetime
       alpha = smoothstep(1, 0.6, age) * (1 - age)
     Sparks die when age > 1 and the slot is reused on next emission.

     A continuous halo at the pointer (additive radial gradient in the
     fragment shader) fades out when the input is inactive.

   Ring buffer sizing
     At sparkleRate=2.0, a fast drag covers ~1.2 fragUV/sec and emits
     ~2.4 sparks/frame at 60fps, so ~144 sparks/sec. With a 1.2 s
     lifetime that's ~173 live sparks at any time. We allocate 1024
     slots — enough headroom for max sparkleRate (4.0) and max
     lifetime (2.5 s) (~600 live sparks) without ever overwriting a
     visible spark.

   Coordinate spaces
     fragCoord  — pixel coords [0..res.x] x [0..res.y]
     fragUV     — aspect-corrected centred [-aspect/2..aspect/2] x [-0.5..0.5]
     floorUV    — perspective-projected grid space, ground plane below camera
     u_input    — runtime pointer in 0..1 (top-left origin); Y FLIPPED vs fragUV
     particle p — in fragUV space (so it sits over the same coordinate
                  system the background grid uses; no need to convert
                  per-frame to pixels).

   Reduced-motion / static
     When reducedMotion is on, or the input mode is 'none', or the pointer
     has never been active, we render a small frozen cluster of ~24 sparks
     near the centre — no rAF particle work, but the gallery thumbnail
     still reads as a finished poster shot.

   Anti-patterns checked off (per skill catalog):
     • multi-step non-linear hash for grain (no fract(sin(BIG)) anywhere)
     • all per-frame buffers pre-allocated; no new Float32Array in rAF
     • additive particles with smoothstep alpha fade — no popping
     • no GLSL ES 3.00 reserved words used as identifiers
     • no backticks in GLSL comments inside the template literals
   ───────────────────────────────────────────────────────────────────────── */
function TouchSparkleGridHero(props) {
    const { rootRef, input, reducedMotion, gridColor = '#2a4a6a', gridSpacing = 0.18, perspectiveDepth = 1.0, horizonFade = 0.85, sparkleSize = 4, sparkleRate = 2.0, sparkleLifetime = 1.2, colorA = '#ff3eb5', colorB = '#3effff', haloRadius = 0.35, haloIntensity = 1.2, transparent = false, backgroundColor = '#02020a', } = props;
    const content = useContent(props);
    useHeroReady(props);
    const inputMode = input?.mode ?? 'pointer';
    const inputActive = !!input?.active;
    const inputX = typeof input?.x === 'number' ? input.x : 0.5;
    const inputY = typeof input?.y === 'number' ? input.y : 0.5;
    const isStatic = !!reducedMotion || inputMode === 'none' || !inputActive;
    const stageProps = {
        gridColor,
        gridSpacing,
        perspectiveDepth,
        horizonFade,
        sparkleSize,
        sparkleRate,
        sparkleLifetime,
        colorA,
        colorB,
        haloRadius,
        haloIntensity,
        transparent: !!transparent,
        backgroundColor,
        pointerX: inputX,
        pointerY: inputY,
        pointerActive: inputActive,
        isStatic,
        reducedMotion: !!reducedMotion,
        rootRef,
        size: props.size,
    };
    return (_jsxs(_Fragment, { children: [_jsx("crazygl-stage", { style: { background: transparent ? 'transparent' : backgroundColor }, children: _jsx(GridStage, { ...stageProps }) }), _jsx("crazygl-content", { children: _jsx("div", { className: "crazygl-touch-sparkle-copy", children: content.node }) })] }));
}
export default function TouchSparkleGrid(props) {
    return _jsx(CrazyGLWrapper, { hero: TouchSparkleGridHero, metadata: metadata, ...props });
}
export { metadata };
