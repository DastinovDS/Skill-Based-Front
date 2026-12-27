/** Which look is drawn now; the swapped views read it. Set before a scene is built. */
export type VariantId = 'T0' | 'A' | 'B' | 'C' | 'D' | 'E';

export const look: {
  variant: VariantId;
  /** The nodes of the snapshot shown now, buildings included (the client's own icons are gated off). */
  nodes: readonly { has_barracks: boolean | null; factory: boolean; owner: 0 | 1 | null }[];
  /** The nodes with a fight now. */
  fighting: ReadonlySet<number>;
  /** The place in focus (E): the hovered or selected node, a node or the edge of a road fight. */
  focus: number | null;
  /** Where the pieces stand that B draws larger (world units), set by the fights of the frame. */
  larger: { x: number; y: number }[];
  /** The last stretch of the opponent's plans (world units): what would stand there gives way. */
  /** Where the pieces stand (world units). */
  pieces: { x: number; y: number }[];
  threats: { x: number; y: number }[];
} = { variant: 'T0', nodes: [], fighting: new Set(), focus: null, larger: [], pieces: [], threats: [] };
