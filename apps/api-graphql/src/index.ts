import { createYoga } from "graphql-yoga";
import { createServer } from "node:http";
import { schema } from "./schema";

const yoga = createYoga({
  schema,
  graphqlEndpoint: "/graphql", // Default, but explicit is nice
});

const server = createServer(yoga);

const port = 3003;

server.listen(port, () => {
  console.log(`GraphQL API listening at http://localhost:${port}/graphql`);
});
