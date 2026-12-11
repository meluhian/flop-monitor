import { relay } from '../../relay.mjs';
export const onRequest = ({request}) => relay(request);
