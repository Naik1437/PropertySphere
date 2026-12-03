export default {async rewrites(){return process.env.VERCEL ? [] : [{source:'/api/v1/:path*',destination:(process.env.API_ORIGIN||'http://127.0.0.1:4000')+'/api/v1/:path*'}]}};
