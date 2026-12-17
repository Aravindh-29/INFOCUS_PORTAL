// Each pair identifies the Git blob and its verified historical Windows copy.
// The SQL content matches, but some lines in the Windows copy ended in CRLF.
const historicalChecksums = new Map([
 ['002_internal_efforts.sql', [
  '277af7735a7e03a33834e185af6c8a628df7b89d589904aa24c0b465b62d179f',
  '86c1a45f60548a576f63c0fb365de2857711d1f27ce7add2e49b6e743b88c92c',
 ]],
 ['003_other_efforts.sql', [
  'b3968b8124002bd60c2046e7270de2c164f383eed37e9fef7cdcf5eb2bc1aad7',
  '61dfbdb49d31045232ae1b2c28824c9c8bd08a2ab77083fb5f157ed9be2a1556',
 ]],
 ['004_portal_configuration.sql', [
  'a9289341ca590e1c7e17f3f8fb170bf68ff26936a33a31a385d418da63922c1c',
  '95c63c9dd44cec643e221704cb3828896b856baf04b9cd7b44b05d2abda90715',
 ]],
 ['006_flexible_effort.sql', [
  'd72e8c55427bc1e7ed4ddd81b70af76590eec3300d6981e9e65e98bb892a9c52',
  '3f85666f3fcab224707994058fc268704d12ca49948adc3f8fd044d8c8f74051',
 ]],
 ['012_leave_type_policies.sql', [
  '3544464a49cf9e75a5266857aa3c13542115f83710b2f2d57932810744700ff3',
  'e6c8f0e8ff5ff77d5fccd34ed1075e16333a8ac2856275a738465be73deaf60c',
 ]],
]);

export function migrationChecksumsMatch(name, actual, recorded) {
 const known = historicalChecksums.get(name);
 return known ? known.includes(actual) && known.includes(recorded) : actual === recorded;
}
