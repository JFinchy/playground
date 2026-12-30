// Invented products for the demo.
export type Product = {
  id: string
  name: string
  tagline: string
  price: string
  delivery: string
  total: string
  facts: string[]
  specs: [name: string, value: string][]
}

export const PRODUCTS: Product[] = [
  {
    id: 'aurora',
    name: 'Aurora headphones',
    tagline: 'Over-ear wireless headphones for long days at a desk and short trips out.',
    price: '£189',
    delivery: '£6',
    total: '£195',
    facts: ['38 hour battery', 'Noise cancelling', 'USB-C charging', '254 g'],
    specs: [
      ['Battery life', '38 hours with noise cancelling on, 52 hours with it off'],
      ['Fast charge', '10 minutes on the cable gives about 4 hours of playback'],
      ['Weight', '254 g without the cable'],
      ['Drivers', '40 mm dynamic drivers in a closed back housing'],
      ['Connections', 'Bluetooth 5.3, USB-C audio and a 3.5 mm cable'],
      ['Codecs', 'SBC, AAC and LDAC over Bluetooth'],
      ['Microphones', 'Six, shared between calls and noise cancelling'],
      ['Folding', 'Cups fold flat into the supplied hard case'],
    ],
  },
  {
    id: 'drift',
    name: 'Drift speaker',
    tagline: 'A portable speaker that survives the kitchen, the garden and the beach.',
    price: '£99',
    delivery: '£4',
    total: '£103',
    facts: ['20 hour battery', 'Splash proof', 'USB-C charging', '640 g'],
    specs: [
      ['Battery life', '20 hours at half volume, around 7 hours at full volume'],
      ['Fast charge', '15 minutes on the cable gives about 3 hours of playback'],
      ['Weight', '640 g including the carry strap'],
      ['Drivers', 'One 80 mm woofer and one 25 mm tweeter'],
      ['Connections', 'Bluetooth 5.3 and a 3.5 mm input'],
      ['Codecs', 'SBC and AAC over Bluetooth'],
      ['Water resistance', 'IP67, so it can sit under water briefly'],
      ['Pairing', 'Two speakers can be paired for stereo sound'],
    ],
  },
]
