// A server that hangs at startup: it never prints the line that says it is listening.
console.log(`pid ${process.pid}`);
setInterval(() => {}, 1000);
