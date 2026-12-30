import { Product } from "@techstore/types";
import { ApolloClient, InMemoryCache, gql, HttpLink } from '@apollo/client';
import type { ProductApi } from "./api";

// --- GraphQL Adapter ---
const client = new ApolloClient({
  link: new HttpLink({ uri: 'http://localhost:3003/graphql' }),
  cache: new InMemoryCache(),
});

const GET_PRODUCTS = gql`
  query GetProducts {
    products {
      id
      name
      description
      price
      image
      stock
    }
  }
`;

const GET_PRODUCT = gql`
  query GetProduct($id: String!) {
    product(id: $id) {
      id
      name
      description
      price
      image
      stock
    }
  }
`;

export const graphqlAdapter: ProductApi = {
  getProducts: async (): Promise<Product[]> => {
    const { data } = await client.query<{ products: Product[] }>({ query: GET_PRODUCTS });
    return data?.products ?? [];
  },
  getProduct: async (id: string): Promise<Product | null> => {
    const { data } = await client.query<{ product: Product | null }>({ 
      query: GET_PRODUCT,
      variables: { id }
    });
    return data?.product ?? null;
  },
};
