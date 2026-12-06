import type { Server } from 'socket.io';

let ioInstance: Server | null = null;

export function setSocketServer(io: Server): void {
    ioInstance = io;
}

export function emitSocketEvent(event: string, payload: unknown): void {
    if (!ioInstance) return;
    ioInstance.emit(event, payload);
}

