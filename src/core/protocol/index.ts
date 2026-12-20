// The protocol subsystem's one door: the message contract, the decoders from unknown, and the bus wrappers.

export { type Bus, busOf, onMessage, requestId, send } from "./bus.ts";
export {
	type ActionDoneMessage,
	type ActionMessage,
	type AppliedMessage,
	type ApplyMessage,
	type ApplyReason,
	CHANNELS,
	type Descriptor,
	deserializeTable,
	type EntryKind,
	type EntryStatus,
	type OpenMessage,
	PROTOCOL_VERSION,
	protocolCompatible,
	type QueryMessage,
	type RegisterMessage,
	type SerializedDef,
	type SerializedTable,
	serializeTable,
} from "./contract.ts";
export {
	decodeAction,
	decodeActionDone,
	decodeApplied,
	decodeApply,
	decodeOpen,
	decodeQuery,
	decodeRegister,
	isSerializedTable,
} from "./decode.ts";
