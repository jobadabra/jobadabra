// Which of the live view's messages is a press (the left button, Enter, Space): shared by live.mjs, which the app loads late, and lib/live-view-handlers.js, which it loads at start.
export const isPress = message => (message?.t === 'mouse' && message.type === 'mousePressed' && message.button === 'left') || (message?.t === 'key' && !message.up && ['Enter', ' '].includes(message.key));
