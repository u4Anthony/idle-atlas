import { fmtNum } from '../../format';

export const fmtRate = (value) => (Number.isFinite(value) ? fmtNum(value) : 'Instant');
