import { jsx as _jsx } from "react/jsx-runtime";
import * as React from 'react';
import { useHeroAnimationFrame } from '@crazygl/core';
// ── Ring buffer size ───────────────────────────────────────────────────────
// At sparkleRate 4 and a fast drag (~1.5 fragUV/sec) we emit ~6 per frame at
// 60fps → ~360/sec. With max lifetime 2.5s that is ~900 live sparks.
// 1024 slots is the next power of two above that.
const PARTICLE_COUNT = 1024;
// Floats per particle in the VBO: x, y, vx, vy, age (0..1), mix (0..1), seed (0..1)
const FLOATS_PER_PARTICLE = 7;
const BG_VERT = `#version 300 es
in vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }`;
// Background shader: dark backdrop + perspective grid + pointer halo.
// Coordinate spaces in this shader:
//   fragCoord — pixel coords [0..res.x] x [0..res.y]
//   fragUV    — aspect-corrected centred [-aspect/2..aspect/2] x [-0.5..0.5]
//   u_input   — pointer in 0..1 (top-left origin); Y FLIPPED vs fragUV
//   floor_xz  — analytic ground plane y=-1, intersected by camera ray;
//               xz on that plane parameterises the grid lines.
const BG_FRAG = `#version 300 es
precision highp float;
out vec4 outColor;

uniform vec2  u_resolution;
uniform float u_time;
uniform vec2  u_input;
uniform float u_inputActive;
uniform vec3  u_bgColor;
uniform vec3  u_gridColor;
uniform float u_gridSpacing;
uniform float u_perspectiveDepth;
uniform float u_horizonFade;
uniform float u_haloRadius;
uniform float u_haloIntensity;
uniform vec3  u_haloColor;
uniform float u_transparent;

// Multi-step non-linear hash (skill catalog). NOT fract(sin(BIG)).
float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

void main() {
	vec2 res = u_resolution;
	vec2 fragUV = (gl_FragCoord.xy - 0.5 * res) / min(res.x, res.y);

	// ── Backdrop ──────────────────────────────────────────────────────
	vec3 col = u_bgColor;

	// Subtle radial vignette darker at edges. r=0 in centre, ~0.7 at corners.
	float r = length(fragUV);
	float vign = 1.0 - smoothstep(0.35, 0.95, r) * 0.65;
	col *= vign;

	// ── Perspective grid ──────────────────────────────────────────────
	// Floor plane y = -1; camera at (0, 0, 0) looking forward (+z).
	// Camera ray direction d = normalize(vec3(fragUV.x, fragUV.y + pitch, focal)).
	// We tilt the camera DOWN by adding a small bias to ray.y so the grid sits
	// in the lower half of the screen with the horizon mid-frame.
	// Intersection with y=-1: t = -1 / d.y (only valid if d.y < 0, i.e. ray
	// pointing downward — the upper half of the screen does not hit the floor).
	float focal = 1.0;
	float pitch = 0.35;              // tilt the camera down so the horizon sits high
	vec3 dir = vec3(fragUV.x, fragUV.y - pitch, focal);
	dir = normalize(dir);

	float gridMask = 0.0;
	float depthFade = 0.0;
	if (dir.y < -1e-3) {
		float t = -1.0 / dir.y;
		// World floor coordinate. perspectiveDepth scales how far the floor recedes;
		// larger value pushes the vanishing point further away (denser-looking grid
		// near the horizon).
		vec3 hit = vec3(dir.x * t, -1.0, dir.z * t) / max(u_perspectiveDepth, 0.01);

		// Scroll the floor slightly so the grid breathes (very slow — not a
		// retro-runway speed; the scene is "still" with subtle drift).
		float scroll = u_time * 0.05;
		vec2 g = vec2(hit.x, hit.z + scroll) / max(u_gridSpacing, 1e-3);

		// Anti-aliased line mask using fwidth: distance to nearest integer in g.
		vec2 gFrac = abs(fract(g - 0.5) - 0.5);
		vec2 gW = fwidth(g) * 1.0;
		vec2 line = smoothstep(gW, vec2(0.0), gFrac);
		gridMask = max(line.x, line.y);

		// Depth fade: lines disappear as t (depth) grows large. horizonFade=1
		// hides them by mid-depth; horizonFade=0 keeps them out to infinity.
		float depth = clamp(t * 0.18, 0.0, 8.0);
		depthFade = exp(-depth * (0.25 + 1.4 * u_horizonFade));
		gridMask *= depthFade;
	}

	col += u_gridColor * gridMask * 0.9;

	// Soft horizon glow band — a thin lift just above where the floor meets
	// the sky, giving the receding floor a sense of atmosphere.
	float horizon = exp(-pow((fragUV.y - 0.0) / 0.04, 2.0)) * 0.18;
	col += u_gridColor * horizon * 0.4;

	// ── Pointer halo ──────────────────────────────────────────────────
	// u_input is 0..1 top-left; fragUV.y is flipped (positive = top).
	vec2 ptrUV = vec2(u_input.x - 0.5, 0.5 - u_input.y) * vec2(res.x / min(res.x, res.y), res.y / min(res.x, res.y));
	float pd = length(fragUV - ptrUV);
	float halo = exp(-pow(pd / max(u_haloRadius, 1e-3), 2.0));
	col += u_haloColor * halo * u_haloIntensity * (0.4 + 0.6 * u_inputActive);

	// Filmic grain via PCG-style mix on integer coords (skill catalog).
	uvec2 g2 = uvec2(gl_FragCoord.xy) ^ uvec2(uint(u_time * 71.41));
	g2 = g2 * 1664525u + 1013904223u;
	g2.x += g2.y * 1664525u; g2.y += g2.x * 1664525u; g2 ^= (g2 >> 16u);
	col += (float(g2.x & 0xFFu) / 255.0 - 0.5) * 0.010;

	float alpha = mix(1.0, max(max(col.r, col.g), col.b), u_transparent);
	outColor = vec4(clamp(col, 0.0, 1.0), alpha);
}`;
const SPARK_VERT = `#version 300 es
in vec2  a_pos;     // particle position in fragUV space
in float a_age;     // 0..1
in float a_mix;     // 0..1 (colour-A to colour-B)
in float a_seed;    // 0..1
uniform vec2  u_resolution;
uniform float u_sparkleSize;
uniform float u_dpr;
out float v_age;
out float v_mix;
out float v_seed;
void main() {
	// fragUV space → clip space. fragUV uses min(res.x,res.y) as the unit.
	float m = min(u_resolution.x, u_resolution.y);
	vec2 ndc = vec2(a_pos.x * m / u_resolution.x * 2.0,
	                a_pos.y * m / u_resolution.y * 2.0);
	gl_Position = vec4(ndc, 0.0, 1.0);
	// Size shrinks with age. Multiply by dpr so the physical pixel size
	// matches what the customizer slider implies in CSS pixels.
	float sizePx = u_sparkleSize * u_dpr * (1.0 - a_age * 0.7);
	// gl_PointSize is in device pixels; clamp to legal range.
	gl_PointSize = clamp(sizePx, 1.0, 64.0);
	v_age = a_age;
	v_mix = a_mix;
	v_seed = a_seed;
}`;
const SPARK_FRAG = `#version 300 es
precision highp float;
in float v_age;
in float v_mix;
in float v_seed;
uniform vec3 u_colorA;
uniform vec3 u_colorB;
out vec4 outColor;
void main() {
	vec2 p = gl_PointCoord - 0.5;
	float r = length(p);
	if (r > 0.5) discard;
	// Radial falloff: bright tight core, soft halo.
	float core = exp(-pow(r * 7.0, 2.0));
	float halo = exp(-pow(r * 3.2, 2.0)) * 0.35;
	float intensity = core + halo;
	// Smoothstep alpha fade so sparks do NOT pop out — the skill catalog
	// calls this out as mandatory for additive particle fields.
	float lifeAlpha = smoothstep(1.0, 0.55, v_age) * (1.0 - v_age * v_age);
	vec3 col = mix(u_colorA, u_colorB, v_mix);
	// Tiny per-spark twinkle from the seed, so the field is not uniform.
	col *= 0.85 + 0.30 * v_seed;
	outColor = vec4(col * intensity * lifeAlpha, intensity * lifeAlpha);
}`;
function parseHex(hex) {
    const h = hex.replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(full, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const err = gl.getShaderInfoLog(s);
        console.error('[touch-sparkle-grid] compile failed:', err);
        gl.deleteShader(s);
        throw new Error(err || 'compile failed');
    }
    return s;
}
function linkProgram(gl, vs, fs) {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.error('[touch-sparkle-grid] link failed:', gl.getProgramInfoLog(program));
        throw new Error('link failed');
    }
    return program;
}
// ── Multi-step non-linear hash, JS side ───────────────────────────────────
// Cheap deterministic PRNG used to seed the static cluster + per-spark jitter.
function hash01(x, y) {
    let px = (x * 123.34) % 1;
    if (px < 0)
        px += 1;
    let py = (y * 456.21) % 1;
    if (py < 0)
        py += 1;
    const d = px * (px + py + 45.32) + py * (py + 45.32);
    let r = (px * py + d) % 1;
    if (r < 0)
        r += 1;
    return r;
}
export default function GridStage(props) {
    const { rootRef, size, gridColor, gridSpacing, perspectiveDepth, horizonFade, sparkleSize, sparkleRate, sparkleLifetime, colorA, colorB, haloRadius, haloIntensity, transparent, backgroundColor, pointerX, pointerY, pointerActive, isStatic, reducedMotion, } = props;
    const canvasRef = React.useRef(null);
    const glRef = React.useRef(null);
    // Background program
    const bgProgRef = React.useRef(null);
    const bgURef = React.useRef({});
    const bgVaoRef = React.useRef(null);
    // Spark program
    const sparkProgRef = React.useRef(null);
    const sparkURef = React.useRef({});
    const sparkVaoRef = React.useRef(null);
    const sparkVboRef = React.useRef(null);
    // Ring buffer (pre-allocated once) — flat Float32Array, 7 floats per slot.
    const sparkDataRef = React.useRef(new Float32Array(PARTICLE_COUNT * FLOATS_PER_PARTICLE));
    const sparkHeadRef = React.useRef(0);
    const sparkAliveRef = React.useRef(new Uint8Array(PARTICLE_COUNT));
    // Pointer tracking for distance-based emission.
    const prevPointerRef = React.useRef({ x: 0, y: 0, init: false });
    const emissionLeftoverRef = React.useRef(0);
    // Init GL once.
    React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas)
            return;
        const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: false });
        if (!gl)
            return;
        glRef.current = gl;
        try {
            // Full-screen tri buffer (shared)
            const quadBuf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
            // ── Background program ─────────────────────────────────────
            const bgProg = linkProgram(gl, BG_VERT, BG_FRAG);
            bgProgRef.current = bgProg;
            gl.useProgram(bgProg);
            const bgVao = gl.createVertexArray();
            gl.bindVertexArray(bgVao);
            gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
            const bgPosLoc = gl.getAttribLocation(bgProg, 'a_position');
            gl.enableVertexAttribArray(bgPosLoc);
            gl.vertexAttribPointer(bgPosLoc, 2, gl.FLOAT, false, 0, 0);
            gl.bindVertexArray(null);
            bgVaoRef.current = bgVao;
            for (const name of [
                'u_resolution', 'u_time', 'u_input', 'u_inputActive',
                'u_bgColor', 'u_gridColor', 'u_gridSpacing',
                'u_perspectiveDepth', 'u_horizonFade',
                'u_haloRadius', 'u_haloIntensity', 'u_haloColor', 'u_transparent',
            ]) {
                bgURef.current[name] = gl.getUniformLocation(bgProg, name);
            }
            // ── Spark program ──────────────────────────────────────────
            const sparkProg = linkProgram(gl, SPARK_VERT, SPARK_FRAG);
            sparkProgRef.current = sparkProg;
            gl.useProgram(sparkProg);
            const sparkVao = gl.createVertexArray();
            gl.bindVertexArray(sparkVao);
            const sparkVbo = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, sparkVbo);
            gl.bufferData(gl.ARRAY_BUFFER, sparkDataRef.current.byteLength, gl.DYNAMIC_DRAW);
            const stride = FLOATS_PER_PARTICLE * 4;
            const posLoc = gl.getAttribLocation(sparkProg, 'a_pos');
            const ageLoc = gl.getAttribLocation(sparkProg, 'a_age');
            const mixLoc = gl.getAttribLocation(sparkProg, 'a_mix');
            const seedLoc = gl.getAttribLocation(sparkProg, 'a_seed');
            gl.enableVertexAttribArray(posLoc);
            gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, stride, 0);
            gl.enableVertexAttribArray(ageLoc);
            gl.vertexAttribPointer(ageLoc, 1, gl.FLOAT, false, stride, 4 * 4);
            gl.enableVertexAttribArray(mixLoc);
            gl.vertexAttribPointer(mixLoc, 1, gl.FLOAT, false, stride, 5 * 4);
            gl.enableVertexAttribArray(seedLoc);
            gl.vertexAttribPointer(seedLoc, 1, gl.FLOAT, false, stride, 6 * 4);
            gl.bindVertexArray(null);
            sparkVaoRef.current = sparkVao;
            sparkVboRef.current = sparkVbo;
            for (const name of [
                'u_resolution', 'u_sparkleSize', 'u_dpr', 'u_colorA', 'u_colorB',
            ]) {
                sparkURef.current[name] = gl.getUniformLocation(sparkProg, name);
            }
        }
        catch {
            /* compile / link error already logged */
        }
        // Eslint hint: returning a cleanup that releases GL objects is nice-to-have,
        // but the canvas itself goes away on unmount and the GL context with it.
    }, []);
    // Resize
    React.useEffect(() => {
        const canvas = canvasRef.current;
        const gl = glRef.current;
        if (!canvas || !gl)
            return;
        const dpr = Math.min(size.dpr, 2);
        const w = Math.max(1, Math.floor(size.width * dpr));
        const h = Math.max(1, Math.floor(size.height * dpr));
        if (canvas.width !== w)
            canvas.width = w;
        if (canvas.height !== h)
            canvas.height = h;
        gl.viewport(0, 0, w, h);
    }, [size?.width, size?.height, size?.dpr]);
    // Seed the static cluster once when we are in static mode.
    const staticSeededRef = React.useRef(false);
    React.useEffect(() => {
        if (!isStatic) {
            staticSeededRef.current = false;
            return;
        }
        if (staticSeededRef.current)
            return;
        // Build a small frozen cluster of ~24 sparks at varied ages.
        const data = sparkDataRef.current;
        const alive = sparkAliveRef.current;
        for (let i = 0; i < PARTICLE_COUNT; i++)
            alive[i] = 0;
        const N = 24;
        for (let i = 0; i < N; i++) {
            const r = hash01(i + 0.1, 7.3);
            const theta = hash01(i + 0.7, 2.1) * Math.PI * 2;
            const rad = 0.04 + r * 0.10;
            const off = i * FLOATS_PER_PARTICLE;
            data[off + 0] = Math.cos(theta) * rad;
            data[off + 1] = Math.sin(theta) * rad - 0.02;
            data[off + 2] = 0; // vx
            data[off + 3] = 0; // vy
            data[off + 4] = 0.15 + hash01(i + 0.3, 5.5) * 0.5; // age — varied
            data[off + 5] = hash01(i + 0.5, 11.1); // mix
            data[off + 6] = hash01(i + 0.9, 3.3); // seed
            alive[i] = 1;
        }
        staticSeededRef.current = true;
        sparkHeadRef.current = N % PARTICLE_COUNT;
        // Reset pointer travel state so a later un-pause doesn't dump a burst.
        prevPointerRef.current.init = false;
        emissionLeftoverRef.current = 0;
    }, [isStatic]);
    const effSpeed = reducedMotion ? 0 : 1;
    useHeroAnimationFrame(rootRef, ({ delta, elapsed }) => {
        const gl = glRef.current;
        const canvas = canvasRef.current;
        const bgProg = bgProgRef.current;
        const sparkProg = sparkProgRef.current;
        if (!gl || !canvas || !bgProg || !sparkProg)
            return;
        const dt = Math.min(delta, 0.05) * effSpeed;
        const [bgR, bgG, bgB] = parseHex(backgroundColor);
        const [grR, grG, grB] = parseHex(gridColor);
        const [aR, aG, aB] = parseHex(colorA);
        const [bR, bG, bB] = parseHex(colorB);
        // Halo colour: mix of the two sparkle colours — feels integrated.
        const hR = aR * 0.6 + bR * 0.4;
        const hG = aG * 0.6 + bG * 0.4;
        const hB = aB * 0.6 + bB * 0.4;
        const data = sparkDataRef.current;
        const alive = sparkAliveRef.current;
        // ── Particle update + emission (skip when static) ───────────
        if (!isStatic) {
            // Distance-based emission. Pointer is in 0..1 top-left; convert to
            // fragUV space so distances match the particle positions.
            // fragUV convention here matches the shader: (px - res/2) / min(res).
            const minDim = Math.min(canvas.width, canvas.height);
            const halfW = canvas.width / minDim;
            const halfH = canvas.height / minDim;
            const cursorUVx = (pointerX - 0.5) * halfW * 2;
            const cursorUVy = (0.5 - pointerY) * halfH * 2;
            const prev = prevPointerRef.current;
            let travel = 0;
            if (prev.init && pointerActive) {
                travel = Math.hypot(cursorUVx - prev.x, cursorUVy - prev.y);
            }
            prev.x = cursorUVx;
            prev.y = cursorUVy;
            prev.init = true;
            // "Reference unit" — 1.0 fragUV ≈ one screen diagonal. At
            // sparkleRate=2.0, 1 fragUV of travel emits ~2 sparks. Scale up
            // modestly so even modest drags produce a visible trail.
            const wantEmit = travel * sparkleRate * 16 + emissionLeftoverRef.current;
            let emit = Math.floor(wantEmit);
            emissionLeftoverRef.current = wantEmit - emit;
            // Cap per-frame emission to avoid catastrophic bursts on tab resume.
            if (emit > 12)
                emit = 12;
            for (let i = 0; i < emit; i++) {
                const slot = sparkHeadRef.current;
                sparkHeadRef.current = (slot + 1) % PARTICLE_COUNT;
                const off = slot * FLOATS_PER_PARTICLE;
                const theta = hash01(elapsed * 19.7 + i, slot * 0.13) * Math.PI * 2;
                const speed = 0.05 + hash01(elapsed * 23.1 + i, slot * 0.07) * 0.18;
                data[off + 0] = cursorUVx + (hash01(elapsed * 11.3 + i, slot * 0.21) - 0.5) * 0.01;
                data[off + 1] = cursorUVy + (hash01(elapsed * 13.9 + i, slot * 0.17) - 0.5) * 0.01;
                data[off + 2] = Math.cos(theta) * speed;
                data[off + 3] = Math.sin(theta) * speed + 0.04; // mild upward bias on spawn
                data[off + 4] = 0; // age
                data[off + 5] = hash01(elapsed * 7.1 + i, slot * 0.29); // colour mix
                data[off + 6] = hash01(elapsed * 5.3 + i, slot * 0.37); // seed
                alive[slot] = 1;
            }
            // Integrate every alive slot.
            const invLife = 1 / Math.max(sparkleLifetime, 0.1);
            for (let s = 0; s < PARTICLE_COUNT; s++) {
                if (!alive[s])
                    continue;
                const off = s * FLOATS_PER_PARTICLE;
                // position += velocity * dt
                data[off + 0] += data[off + 2] * dt;
                data[off + 1] += data[off + 3] * dt;
                // gentle upward buoyancy + drag
                data[off + 3] += 0.12 * dt;
                data[off + 2] *= 0.985;
                data[off + 3] *= 0.985;
                // age
                const newAge = data[off + 4] + dt * invLife;
                data[off + 4] = newAge;
                if (newAge >= 1) {
                    alive[s] = 0;
                    // Park the spark off-screen so any stale draw doesn't show.
                    data[off + 0] = 999;
                    data[off + 1] = 999;
                }
            }
        }
        // ── Draw ────────────────────────────────────────────────────
        // Clear to transparent — the bg pass writes its own colour. (When
        // transparent=true the bg shader passes through with low alpha.)
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.disable(gl.DEPTH_TEST);
        // Pass 1 — background grid + halo.
        gl.disable(gl.BLEND);
        gl.useProgram(bgProg);
        gl.bindVertexArray(bgVaoRef.current);
        const u = bgURef.current;
        gl.uniform2f(u.u_resolution, canvas.width, canvas.height);
        gl.uniform1f(u.u_time, elapsed * effSpeed);
        gl.uniform2f(u.u_input, pointerX, pointerY);
        gl.uniform1f(u.u_inputActive, pointerActive ? 1 : 0);
        gl.uniform3f(u.u_bgColor, bgR, bgG, bgB);
        gl.uniform3f(u.u_gridColor, grR, grG, grB);
        gl.uniform1f(u.u_gridSpacing, gridSpacing);
        gl.uniform1f(u.u_perspectiveDepth, perspectiveDepth);
        gl.uniform1f(u.u_horizonFade, horizonFade);
        gl.uniform1f(u.u_haloRadius, haloRadius);
        gl.uniform1f(u.u_haloIntensity, haloIntensity);
        gl.uniform3f(u.u_haloColor, hR, hG, hB);
        gl.uniform1f(u.u_transparent, transparent ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        // Pass 2 — sparks, additive blend.
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.useProgram(sparkProg);
        gl.bindVertexArray(sparkVaoRef.current);
        gl.bindBuffer(gl.ARRAY_BUFFER, sparkVboRef.current);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, sparkDataRef.current);
        const su = sparkURef.current;
        gl.uniform2f(su.u_resolution, canvas.width, canvas.height);
        gl.uniform1f(su.u_sparkleSize, sparkleSize);
        gl.uniform1f(su.u_dpr, Math.min(size?.dpr ?? 1, 2));
        gl.uniform3f(su.u_colorA, aR, aG, aB);
        gl.uniform3f(su.u_colorB, bR, bG, bB);
        gl.drawArrays(gl.POINTS, 0, PARTICLE_COUNT);
        gl.bindVertexArray(null);
        gl.disable(gl.BLEND);
    });
    return (_jsx("canvas", { ref: canvasRef, className: "crazygl-touch-sparkle-canvas", "aria-hidden": "true" }));
}
