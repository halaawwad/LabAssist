import { expect, it } from 'vitest';
import { displayPercent, displayPercentChange } from '../../../shared/project-work/percent';
it.each([[19.950000000000003,20],[66.66666666666666,67],[0,0],[100,100],[-4,0],[140,100],[NaN,0],[Infinity,0]])('renders %s as a bounded compact percentage %s', (value, expected) => {
  expect(displayPercent(value)).toBe(expected);
});

it.each([[-19.950000000000003,-20],[66.66666666666666,67],[NaN,0],[0,0]])('keeps signed progress change %s compact as %s', (value, expected) => { expect(displayPercentChange(value)).toBe(expected); });
