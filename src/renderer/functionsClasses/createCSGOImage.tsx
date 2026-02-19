export function createCSGOImage(urlEndpath?: string): string {
  const normalizedPath = (urlEndpath || '').replace(/^\/+/, '');
  return (
    'https://images.skinledger.com/counterstrike/' + normalizedPath + '.png'
  );
}
