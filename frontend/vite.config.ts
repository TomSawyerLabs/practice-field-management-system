import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { Plugin } from 'vite';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { createReadStream, statSync } from 'node:fs';

/** Serve /sounds/* from the project-root sounds/ directory during dev. */
function serveSounds(): Plugin {
  const soundsDir = resolve(__dirname, '..', 'sounds');
  return {
    name: 'serve-sounds',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0];
        if (!url?.startsWith('/sounds/')) return next();

        const fileName = url.slice('/sounds/'.length);
        // Prevent directory traversal
        if (fileName.includes('..') || fileName.includes('/')) {
          res.statusCode = 400;
          res.end();
          return;
        }

        const filePath = join(soundsDir, fileName);
        try {
          const stat = statSync(filePath);
          res.setHeader('Content-Type', 'audio/wav');
          res.setHeader('Content-Length', stat.size);
          createReadStream(filePath).pipe(res);
        } catch {
          res.statusCode = 404;
          res.end();
        }
      });
    },
  };
}

function stationRoutes(): Plugin {
  return {
    name: 'station-routes',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0];

        // Redirect legacy station URLs to root
        if (url?.match(/^\/(red|blue)[1-3]$/)) {
          res.writeHead(302, { Location: '/' });
          res.end();
          return;
        }

        // Legacy /control/<ssid> → redirect to /<ssid>
        if (url?.startsWith('/control/')) {
          const ssid = url.slice('/control/'.length);
          res.writeHead(302, { Location: `/${ssid}` });
          res.end();
          return;
        }

        // Team control page: /<teamNumber> or /<teamNumber-suffix> → control.html
        if (url?.match(/^\/\d/)) {
          req.url = '/control.html';
        }
        if (url === '/admin') {
          req.url = '/admin.html';
        }
        if (url === '/logs') {
          req.url = '/logs.html';
        }
        if (url === '/network') {
          req.url = '/network.html';
        }
        // Field-staff network triage page → csa.html
        if (url === '/csa') {
          req.url = '/csa.html';
        }
        // Match queue manager → queue.html
        if (url === '/queue') {
          req.url = '/queue.html';
        }
        // The match line, for teams → line.html
        if (url === '/line') {
          req.url = '/line.html';
        }
        if (url === '/route') {
          req.url = '/route.html';
        }
        // Team login, where a locked team's robots send unknown laptops
        if (url === '/login') {
          req.url = '/login.html';
        }
        if (url === '/test') {
          req.url = '/test.html';
        }
        if (url === '/match') {
          req.url = '/match.html';
        }
        // Staff ready-up page: /staff (role rides in ?role=…, so match on the
        // path only) → staff.html
        if (url?.split('?')[0] === '/staff') {
          req.url = '/staff.html';
        }
        if (
          url === '/scores' ||
          url?.split('?')[0] === '/camera-feed' ||
          url?.startsWith('/matches/') ||
          url?.startsWith('/practice/')
        ) {
          req.url = '/scores.html';
        }
        if (url === '/usage') {
          req.url = '/usage.html';
        }
        if (url === '/timelapse') {
          req.url = '/timelapse.html';
        }
        if (url === '/recordings') {
          req.url = '/recordings.html';
        }
        if (url === '/setup') {
          req.url = '/setup.html';
        }
        if (url === '/support') {
          // Redirect old /support URL to home — support is now a widget on every page
          res.writeHead(302, { Location: '/' });
          res.end();
          return;
        }

        // Fallback: serve 404 page for unrecognized paths (skip assets/files with extensions,
        // Vite internal routes like /@vite/client, and /api/* paths that the dev
        // proxy forwards to the backend). Re-derive from req.url so paths the
        // rewrites above already mapped to an .html file are left alone.
        const finalUrl = req.url?.split('?')[0];
        if (
          finalUrl &&
          !finalUrl.includes('.') &&
          finalUrl !== '/' &&
          !finalUrl.startsWith('/@') &&
          !finalUrl.startsWith('/api/')
        ) {
          req.url = '/404.html';
        }

        next();
      });
    },
  };
}

// https://vite.dev/config/
function gitVersion(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf-8' }).trim();
  } catch {
    return 'unknown';
  }
}

export default defineConfig({
  define: {
    __BUILD_VERSION__: JSON.stringify(gitVersion()),
  },
  plugins: [react(), serveSounds(), stationRoutes()],
  server: {
    proxy: {
      '/ws': {
        target: 'ws://localhost:3000',
        ws: true,
        changeOrigin: true,
      },
      '/health': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/api/team-avatar': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/api/video-proxy': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/api/public': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/api/recordings': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/api/manifest': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      // Keeps the page's Host: the backend refuses a POST whose Origin and
      // Host disagree (a form on another site).
      '/api/team-auth': {
        target: 'http://localhost:3000',
      },
      '/api/timelapse': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        control: 'control.html',
        admin: 'admin.html',
        logs: 'logs.html',
        network: 'network.html',
        csa: 'csa.html',
        queue: 'queue.html',
        line: 'line.html',
        route: 'route.html',
        login: 'login.html',
        test: 'test.html',
        scores: 'scores.html',
        match: 'match.html',
        staff: 'staff.html',
        usage: 'usage.html',
        timelapse: 'timelapse.html',
        recordings: 'recordings.html',
        setup: 'setup.html',
        notfound: '404.html',
      },
    },
  },
});
