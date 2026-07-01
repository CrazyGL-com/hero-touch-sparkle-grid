import * as React from 'react';
interface StageProps {
    rootRef: React.RefObject<HTMLElement | null>;
    size: {
        width: number;
        height: number;
        dpr: number;
    };
    gridColor: string;
    gridSpacing: number;
    perspectiveDepth: number;
    horizonFade: number;
    sparkleSize: number;
    sparkleRate: number;
    sparkleLifetime: number;
    colorA: string;
    colorB: string;
    haloRadius: number;
    haloIntensity: number;
    transparent: boolean;
    backgroundColor: string;
    pointerX: number;
    pointerY: number;
    pointerActive: boolean;
    isStatic: boolean;
    reducedMotion: boolean;
}
export default function GridStage(props: StageProps): import("react/jsx-runtime").JSX.Element;
export {};
