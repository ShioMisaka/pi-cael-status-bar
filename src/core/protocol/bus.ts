import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * The one channel shape every entry and the panel share. Entries and the panel are separate pi extensions
 * with no shared memory — even two entries of one package get separate module instances — so plain-JSON
 * messages over this bus are the only thing they can agree on.
 */
export interface Bus {
	on(channel: string, handler: (data: unknown) => void): () => void;
	emit(channel: string, data: unknown): void;
}

export function busOf(pi: Pick<ExtensionAPI, "events">): Bus {
	// pi.events already answers exactly the Bus shape — synchronous broadcast, `on` returns the unsubscribe
	// function pi itself returns — so the wrap is identity and nothing buffers or filters behind the caller's back.
	return pi.events;
}

export function onMessage<M>(
	bus: Bus,
	channel: string,
	decode: (data: unknown) => M | null,
	handler: (message: M) => void,
): () => void {
	// The decoder is the trust boundary: whatever it rejects is dropped before the handler can see it, so a
	// malformed emit from any extension never reaches feature code. A throw is a reject too: a peer can emit
	// a live object whose getter throws, and that must not throw into pi's dispatch.
	return bus.on(channel, (data) => {
		let message: M | null;
		try {
			message = decode(data);
		} catch {
			return;
		}
		if (message !== null) handler(message);
	});
}

export function send<M>(bus: Bus, channel: string, message: M): void {
	bus.emit(channel, message);
}

let counter = 0;

export function requestId(): string {
	// "<pid>-<counter>": unique inside the process without coordination and unique across processes by the pid,
	// which is all a request/response pair over the bus needs — no registry of live ids anywhere.
	return `${process.pid}-${++counter}`;
}
