declare module "*.css";
declare module "*.webp" {
  const url: string;
  export default url;
}
declare module "*.txt?raw" {
  const text: string;
  export default text;
}
