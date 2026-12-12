import { subscribeToRoom } from './roomConnection.js';

// Socket.IO keeps retrying transport failures while socket.active is true.
// Keep the room mounted so subscribeToRoom can rejoin with the original password.
export function subscribeToSession(socket, payload, onJoined, onExit, onRetry) {
  const retry = reason => {
    if (reason === 'io server disconnect' && !socket.active) {
      onExit('Máy chủ đã ngắt kết nối. Vui lòng đăng nhập lại.');
    } else {
      onRetry();
    }
  };
  socket.on('disconnect', retry);
  const stop = subscribeToRoom(socket, payload, onJoined, error => {
    if (!socket.connected && socket.active) onRetry();
    else onExit(error);
  });
  return () => {
    socket.off('disconnect', retry);
    stop();
  };
}

export function controlsRoom(room, socket, userId) {
  return room.hostSocketId === undefined ? room.hostId === userId
    : !!socket.id && room.hostSocketId === socket.id;
}
