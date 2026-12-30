import type { Container, Text } from 'pixi.js';
import { FIGURE } from '@client/render/figureLayout.ts';
import { FigureView as Base } from 'real:figureView';
import { here, over } from '../now.ts';
import type { Token } from './shapes.ts';

export * from 'real:figureView';

interface Figure {
  readonly view: Container;
  readonly token: Token;
  readonly plate: Container;
  readonly plateText: Text;
  plateWidth: number;
}
/** The least size of the text of the plate under an enemy on a road, css px. */
const PLATE_LEAST = 13;

/** The enemy on a road: outside today's look its plate keeps a least size on the screen as well. */
export class FigureView extends Base {
  // @ts-expect-error private in the client
  private clearSigns(figure: Figure, counted: boolean, cameraScale: number): void {
    const base = (Base.prototype as unknown as { clearSigns(f: Figure, c: boolean, z: number): void }).clearSigns;
    const { plate, token, view } = figure;
    if (here.look === 'now') {
      plate.scale.set(1);
      base.call(this, figure, counted, cameraScale);
      return;
    }
    const s = view.scale.x * cameraScale;
    const q = over(FIGURE.plate.fontSize * s, PLATE_LEAST) / (FIGURE.plate.fontSize * s);
    plate.scale.set(q);
    plate.y = Math.max(FIGURE.plate.drop, token.bottom * token.view.scale.x + (FIGURE.plate.height * q) / 2 + 1 / s);
    const width = figure.plateWidth;
    figure.plateWidth = width * q;
    base.call(this, figure, counted, cameraScale);
    figure.plateWidth = width;
    // Where the plate has no room a range moves into the helmet, as an exact number does today, and
    // sooner: two faint ranges side by side are none.
    if (counted || !plate.visible || plate.alpha >= 1) {
      token.range = null;
      return;
    }
    plate.alpha = Math.max(0, (plate.alpha - 0.7) / 0.3);
    token.range = { text: figure.plateText.text, share: 1 - plate.alpha };
  }
}
