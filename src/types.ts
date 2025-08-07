export type WeaponId = 'pistol' | 'shotgun' | 'sniper'

export interface WeaponSpec {
  id: WeaponId
  name: string
  damage: number
  headshotMultiplier: number
  fireRate: number
  reloadTime: number
  magazineSize: number
  pellets?: number
  spreadDeg?: number
  ballistic?: boolean
}

export interface EnemyEntity {
  id: number
  root: THREE.Object3D
  body: import('cannon-es').Body
  head: THREE.Mesh
  health: number
  isAlive: boolean
}

