// Dedicated pack IDs. The reviewed experimental projects retain their own private IDs.
export const SAND = {
  drift: "ast_8724d8ae57d0ccd5cd1699aea89a0207",
  grain: "ast_d5a17abf9e5a839de68597dfa9dd2903",
  wet: "ast_640c26f09dfe6f0e6c4611bdaee2bb82"
} as const;
export const BEACH_TYPES = {
  chips: "ast_26b242bf92a44eed8e7b2405c33a3e63",
  cockle: "ast_3913e137f2c946600c6d1f67e941898a",
  fibre: "ast_7eb4e6e6a3fb1938666ab4a87d23f0bc",
  leaves: "ast_5dab561b9e79ad13e9950f03912fed48",
  marram: "ast_9ccc549bfd907f862cf8c754defacc03",
  minerals: "ast_0c5f7a2fcdccc8d7848531c2794b6a1a",
  oval: "ast_a434444fbf6145e2da43e87bce15ebc2",
  runner: "ast_77f542269ce813eace2015abed04793f",
  scallop: "ast_367d95e94bb1f4bf8343f8756adcaffb",
  shoot: "ast_fd7e49f7597b3a7752e9ff970caea75b",
  snail: "ast_feda9dbe95309aa7970247ff47a141e8",
  straw: "ast_36177c07725c0b1e11b562af9a1a2e0d",
  twigs: "ast_8e2863d9ef568e086da77b306043e0ff",
  washed: "ast_8936d6e7341bdf1d25c9c6d5dec3d994",
  wood: "ast_0d89c0bb27d02d8f141a078517b912b1",
  wrack: "ast_7fdbb250ae9bf51778c80b405c2de5fe"
} as const;
export type BeachType = keyof typeof BEACH_TYPES;
