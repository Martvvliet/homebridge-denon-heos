/*
 * Puts simulated receivers on addresses from 192.0.2.0/24, a range that is reserved for
 * documentation. Connections to it are sent to a server on this computer, so the tests can use
 * the real ports (23, 80, 8080) without special rights and without a receiver.
 * Nothing the tests do reaches the real network: SSDP searches are answered here too.
 */
import net from 'node:net';
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import { syncBuiltinESMExports } from 'node:module';

const routes = new Map();		/* '192.0.2.1:23' -> local port */
const ssdpDevices = [];			/* { address, headers } */
const hostnames = new Map();	/* 'denon.test' -> '192.0.2.1' */
let lastAddress = 0;
let searches = 0;

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function(...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const name = options && typeof options === 'object' ? options.host : undefined;
  const host = hostnames.get(name) ?? name;

  if (host && host.startsWith('192.0.2.')) {
    const port = routes.get(host + ':' + options.port);
    options.host = '127.0.0.1';
    /* Port 1 is closed: the connection is refused, like on a receiver without that service */
    options.port = port || 1;
  }
  return connect.apply(this, args);
};

const lookup = dns.lookup;
dns.lookup = (host, options) => hostnames.has(host) ? Promise.resolve({ address: hostnames.get(host), family: 4 }) : lookup(host, options);
syncBuiltinESMExports();

dgram.Socket.prototype.send = function(...args) {
  const callback = args.find(arg => typeof arg === 'function');
  if (String(args[0]).startsWith('M-SEARCH')) {
    searches++;
    for (const device of ssdpDevices) {
      const answer = Buffer.from('HTTP/1.1 200 OK\r\n' + device.headers.join('\r\n') + '\r\n\r\n');
      setImmediate(() => this.emit('message', answer,
        { address: device.address, family: 'IPv4', port: 1900, size: answer.length }));
    }
  }
  if (callback) {
    setImmediate(callback, null);
  }
};

function newAddress() {
  return '192.0.2.' + (++lastAddress);
}

/* Start a server and make it reachable on the given address and port */
function serve(server, address, port) {
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      routes.set(address + ':' + port, server.address().port);
      resolve();
    });
  });
}

/** How often something searched the network */
const searchCount = () => searches;

export { hostnames, newAddress, searchCount, serve, ssdpDevices };
