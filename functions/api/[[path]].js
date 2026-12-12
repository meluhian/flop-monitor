import { relay } from '../../relay.mjs';
import { r2VoucherSnapshot } from '../../voucher-rank.mjs';

export const onRequest = ({request, env}) => relay(request, {voucherSnapshot: r2VoucherSnapshot(env.VOUCHER_RANKS)});
