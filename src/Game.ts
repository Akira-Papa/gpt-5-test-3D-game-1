import * as THREE from 'three'
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js'
import { World, Vec3, Body, Box, Sphere, Material, ContactMaterial } from 'cannon-es'
import { WeaponId, WeaponSpec, EnemyEntity } from './types'

const WEAPONS: Record<WeaponId, WeaponSpec> = {
  pistol: {
    id: 'pistol', name: 'Pistol', damage: 25, headshotMultiplier: 2.0,
    fireRate: 6, reloadTime: 1.2, magazineSize: 12, spreadDeg: 1.2
  },
  shotgun: {
    id: 'shotgun', name: 'Shotgun', damage: 9, headshotMultiplier: 1.5,
    fireRate: 1.1, reloadTime: 2.6, magazineSize: 6, pellets: 8, spreadDeg: 7.5
  },
  sniper: {
    id: 'sniper', name: 'Sniper', damage: 80, headshotMultiplier: 2.5,
    fireRate: 0.8, reloadTime: 2.8, magazineSize: 5, ballistic: true, spreadDeg: 0.25
  }
}

type ItemPickup = {
  id: number
  mesh: THREE.Mesh
  type: 'health' | 'ammo'
  amount: number
}

export class Game {
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private miniCamera: THREE.OrthographicCamera
  private controls: PointerLockControls
  private world: World
  private clock = new THREE.Clock()
  private accumulator = 0
  private readonly fixedDt = 1 / 60

  private player = {
    position: new THREE.Vector3(0, 1.6, 0),
    velocity: new THREE.Vector3(),
    onGround: true,
    speed: 7,
    health: 100
  }

  private input = { fwd: 0, strafe: 0, jump: false, shoot: false }

  private weaponId: WeaponId = 'pistol'
  private ammoReserve: Record<WeaponId, number> = { pistol: 120, shotgun: 48, sniper: 25 }
  private ammoInMag: Record<WeaponId, number> = { pistol: 12, shotgun: 6, sniper: 5 }
  private lastShotAt = 0
  private isReloading = false

  private bullets: { body: Body, mesh: THREE.Mesh, life: number }[] = []
  private enemies: EnemyEntity[] = []
  private pickups: ItemPickup[] = []
  private nextId = 1

  private wave = 1
  private score = 0
  private combo = 1
  private lastKillTime = 0
  private hiscore = Number(localStorage.getItem('hiscore') || 0)

  private hud = {
    health: document.getElementById('health') as HTMLDivElement,
    ammo: document.getElementById('ammo') as HTMLDivElement,
    weapon: document.getElementById('weapon') as HTMLDivElement,
    wave: document.getElementById('wave') as HTMLDivElement,
    score: document.getElementById('score') as HTMLDivElement,
    combo: document.getElementById('combo') as HTMLDivElement,
    hiscore: document.getElementById('hiscore') as HTMLDivElement,
    startBtn: document.getElementById('startBtn') as HTMLButtonElement,
    lockHint: document.getElementById('lockHint') as HTMLDivElement,
    minimap: document.getElementById('minimap') as HTMLDivElement,
  }

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.renderer.shadowMap.enabled = true
    container.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x0b0f14)

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 500)
    this.camera.position.copy(this.player.position)
    this.controls = new PointerLockControls(this.camera, document.body)
    this.controls.addEventListener('lock', () => {
      this.hud.lockHint.style.display = 'none'
      this.hud.startBtn.style.display = 'none'
    })
    this.controls.addEventListener('unlock', () => {
      this.hud.lockHint.style.display = ''
      this.hud.startBtn.style.display = ''
    })

    // Minimap ortho camera
    const size = 40
    this.miniCamera = new THREE.OrthographicCamera(-size, size, size, -size, 0.1, 200)
    this.miniCamera.up.set(0, 0, -1)
    this.miniCamera.lookAt(new THREE.Vector3(0, -1, 0))

    // Lights
    const ambient = new THREE.AmbientLight(0x8899aa, 0.6)
    this.scene.add(ambient)
    const dir = new THREE.DirectionalLight(0xffffff, 1.1)
    dir.position.set(20, 35, 10)
    dir.castShadow = true
    dir.shadow.mapSize.set(2048, 2048)
    this.scene.add(dir)

    // World (Cannon)
    this.world = new World({ gravity: new Vec3(0, -9.82, 0) })

    const groundMat = new Material('ground')
    const bulletMat = new Material('bullet')
    this.world.addContactMaterial(new ContactMaterial(groundMat, bulletMat, { restitution: 0.2, friction: 0.4 }))

    // Ground
    const groundGeo = new THREE.PlaneGeometry(200, 200)
    const groundMat3 = new THREE.MeshStandardMaterial({ color: 0x243447, roughness: 1 })
    const ground = new THREE.Mesh(groundGeo, groundMat3)
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    this.scene.add(ground)
    const groundBody = new Body({ mass: 0, shape: new Box(new Vec3(100, 0.1, 100)), position: new Vec3(0, -0.05, 0), material: groundMat })
    this.world.addBody(groundBody)

    // Simple obstacles
    for (let i = 0; i < 12; i++) {
      const x = (Math.random() - 0.5) * 120
      const z = (Math.random() - 0.5) * 120
      const h = 1 + Math.random() * 3
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(2, h, 2),
        new THREE.MeshStandardMaterial({ color: 0x334d5c, metalness: 0.1, roughness: 0.8 })
      )
      mesh.position.set(x, h / 2, z)
      mesh.castShadow = true
      mesh.receiveShadow = true
      this.scene.add(mesh)
      const body = new Body({ mass: 0, shape: new Box(new Vec3(1, h / 2, 1)), position: new Vec3(x, h / 2, z) })
      this.world.addBody(body)
    }

    this.bindInputs()
    this.spawnWave()
    this.updateHUD()
    this.animate()
  }

  requestPointerLock() { this.controls.lock() }

  onResize() {
    const w = window.innerWidth, h = window.innerHeight
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  private bindInputs() {
    const onKey = (e: KeyboardEvent, down: boolean) => {
      switch (e.code) {
        case 'KeyW': this.input.fwd = down ? 1 : (this.input.fwd === 1 ? 0 : this.input.fwd); break
        case 'KeyS': this.input.fwd = down ? -1 : (this.input.fwd === -1 ? 0 : this.input.fwd); break
        case 'KeyA': this.input.strafe = down ? -1 : (this.input.strafe === -1 ? 0 : this.input.strafe); break
        case 'KeyD': this.input.strafe = down ? 1 : (this.input.strafe === 1 ? 0 : this.input.strafe); break
        case 'Space': if (down && this.player.onGround) { this.player.velocity.y = 6; this.player.onGround = false } break
        case 'Digit1': if (down) this.switchWeapon('pistol'); break
        case 'Digit2': if (down) this.switchWeapon('shotgun'); break
        case 'Digit3': if (down) this.switchWeapon('sniper'); break
        case 'KeyR': if (down) this.startReload(); break
      }
    }
    window.addEventListener('keydown', (e) => onKey(e, true))
    window.addEventListener('keyup', (e) => onKey(e, false))
    window.addEventListener('mousedown', () => { this.input.shoot = true })
    window.addEventListener('mouseup', () => { this.input.shoot = false })
  }

  private switchWeapon(id: WeaponId) {
    if (this.isReloading) return
    this.weaponId = id
    this.updateHUD()
  }

  private startReload() {
    const spec = WEAPONS[this.weaponId]
    if (this.isReloading) return
    if (this.ammoInMag[this.weaponId] >= spec.magazineSize) return
    if (this.ammoReserve[this.weaponId] <= 0) return
    this.isReloading = true
    setTimeout(() => {
      const need = spec.magazineSize - this.ammoInMag[this.weaponId]
      const take = Math.min(need, this.ammoReserve[this.weaponId])
      this.ammoInMag[this.weaponId] += take
      this.ammoReserve[this.weaponId] -= take
      this.isReloading = false
      this.updateHUD()
    }, spec.reloadTime * 1000)
  }

  private tryShoot(dt: number) {
    const spec = WEAPONS[this.weaponId]
    const now = performance.now() / 1000
    const cooldown = 1 / spec.fireRate
    if (now - this.lastShotAt < cooldown) return
    if (this.isReloading) return
    if (this.ammoInMag[this.weaponId] <= 0) { this.startReload(); return }
    this.lastShotAt = now
    this.ammoInMag[this.weaponId]--
    this.updateHUD()

    if (spec.ballistic) {
      this.fireBallisticProjectile()
    } else if (this.weaponId === 'shotgun' && spec.pellets) {
      for (let i = 0; i < spec.pellets; i++) this.fireHitscan(spec)
    } else {
      this.fireHitscan(spec)
    }
  }

  private fireBallisticProjectile() {
    const dir = new THREE.Vector3()
    this.camera.getWorldDirection(dir)
    const spread = (WEAPONS[this.weaponId].spreadDeg || 0) * (Math.PI/180)
    dir.x += (Math.random() - 0.5) * spread
    dir.y += (Math.random() - 0.5) * spread
    dir.z += (Math.random() - 0.5) * spread
    dir.normalize()

    const speed = 120
    const pos = new THREE.Vector3().copy(this.camera.position)
    const geom = new THREE.SphereGeometry(0.06, 8, 8)
    const mat = new THREE.MeshStandardMaterial({ color: 0xffee88, emissive: 0x332200 })
    const mesh = new THREE.Mesh(geom, mat)
    mesh.castShadow = true
    this.scene.add(mesh)

    const body = new Body({ mass: 0.05, shape: new Sphere(0.06), position: new Vec3(pos.x, pos.y, pos.z) })
    body.velocity.set(dir.x * speed, dir.y * speed, dir.z * speed)
    body.addEventListener('collide', (ev: any) => {
      const hitPos = new THREE.Vector3(body.position.x, body.position.y, body.position.z)
      const enemy = this.enemies.find(e => e.body === ev.body)
      if (enemy) {
        const dmg = WEAPONS[this.weaponId].damage
        this.applyDamage(enemy, dmg, hitPos)
        this.spawnImpact(hitPos, new THREE.Vector3(0,1,0), enemy.root)
      } else {
        this.spawnExplosion(hitPos)
      }
      this.world.removeBody(body)
      this.scene.remove(mesh)
      this.bullets = this.bullets.filter(b => b.body !== body)
    })
    this.world.addBody(body)
    this.bullets.push({ body, mesh, life: 3 })
  }

  private fireHitscan(spec: WeaponSpec) {
    const raycaster = new THREE.Raycaster()
    const dir = new THREE.Vector3()
    this.camera.getWorldDirection(dir)
    const spread = (spec.spreadDeg || 0) * (Math.PI/180)
    dir.x += (Math.random() - 0.5) * spread
    dir.y += (Math.random() - 0.5) * spread
    dir.z += (Math.random() - 0.5) * spread
    dir.normalize()

    raycaster.set(this.camera.position, dir)
    raycaster.far = 200
    const candidates: THREE.Object3D[] = []
    for (const e of this.enemies) {
      if (!e.isAlive) continue
      candidates.push(e.head)
      candidates.push(e.root)
    }
    const hits = raycaster.intersectObjects(candidates, false)
    if (hits.length > 0) {
      const hit = hits[0]
      const enemy = this.enemies.find(e => e.head === hit.object || e.root === hit.object)
      if (enemy) {
        const isHead = hit.object === enemy.head
        const dmg = (spec.damage) * (isHead ? spec.headshotMultiplier : 1)
        this.applyDamage(enemy, dmg, hit.point)
      }
      this.spawnImpact(hit.point, hit.face?.normal || new THREE.Vector3(), hit.object)
    } else {
      const far = new THREE.Vector3().copy(this.camera.position).add(dir.multiplyScalar(50))
      this.spawnImpact(far, new THREE.Vector3(0,1,0))
    }
  }

  private applyDamage(enemy: EnemyEntity, amount: number, at: THREE.Vector3) {
    if (!enemy.isAlive) return
    enemy.health -= amount
    this.spawnBlood(at)
    if (enemy.health <= 0) {
      enemy.isAlive = false
      this.scene.remove(enemy.root)
      this.world.removeBody(enemy.body)
      this.onEnemyKilled()
      if (Math.random() < 0.35) this.spawnPickup(at)
    }
  }

  private onEnemyKilled() {
    const now = performance.now() / 1000
    if (now - this.lastKillTime < 3) this.combo = Math.min(this.combo + 1, 8)
    else this.combo = 1
    this.lastKillTime = now
    const gained = Math.floor(100 * this.combo)
    this.score += gained
    if (this.score > this.hiscore) { this.hiscore = this.score; localStorage.setItem('hiscore', String(this.hiscore)) }
    this.updateHUD()
    if (this.enemies.filter(e => e.isAlive).length === 0) {
      this.wave++
      this.spawnWave()
    }
  }

  private spawnPickup(at: THREE.Vector3) {
    const type: 'health' | 'ammo' = Math.random() < 0.5 ? 'health' : 'ammo'
    const geom = new THREE.DodecahedronGeometry(0.35)
    const mat = new THREE.MeshStandardMaterial({ color: type === 'health' ? 0x2ecc71 : 0xf1c40f, emissive: type === 'health' ? 0x0e3 : 0x540, emissiveIntensity: 0.5 })
    const mesh = new THREE.Mesh(geom, mat)
    mesh.position.copy(at)
    mesh.position.y = 0.5
    mesh.castShadow = true
    this.scene.add(mesh)
    const item: ItemPickup = { id: this.nextId++, mesh, type, amount: type === 'health' ? 30 : 24 }
    this.pickups.push(item)
  }

  private spawnImpact(point: THREE.Vector3, normal: THREE.Vector3, target?: THREE.Object3D) {
    const group = new THREE.Group()
    group.position.copy(point)
    this.scene.add(group)
    const pcount = 12
    const geom = new THREE.SphereGeometry(0.03, 6, 6)
    const mats = [0xffaa00, 0xff5500, 0xffffff].map(c => new THREE.MeshStandardMaterial({ color: c }))
    for (let i = 0; i < pcount; i++) {
      const m = new THREE.Mesh(geom, mats[i % mats.length])
      const dir = new THREE.Vector3((Math.random()-0.5), Math.random(), (Math.random()-0.5)).normalize()
      const speed = 4 + Math.random() * 8
      const life = 0.4 + Math.random() * 0.6
      const start = performance.now() / 1000
      group.add(m)
      const update = () => {
        const t = performance.now() / 1000 - start
        m.position.copy(dir).multiplyScalar(speed * t)
        m.position.y += -4.8 * t * t
        m.scale.setScalar(Math.max(0, 1 - t / life))
        if (t > life) { group.remove(m) }
      }
      ;(m as any).updateParticle = update
    }
    setTimeout(() => this.scene.remove(group), 1000)
  }

  private spawnBlood(point: THREE.Vector3) {
    const geom = new THREE.SphereGeometry(0.035, 6, 6)
    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: 0xdd3344 }))
      mesh.position.copy(point)
      this.scene.add(mesh)
      const dir = new THREE.Vector3((Math.random()-0.5), Math.random(), (Math.random()-0.5)).normalize()
      const speed = 3 + Math.random() * 6
      const life = 0.5 + Math.random() * 0.7
      const start = performance.now() / 1000
      const update = () => {
        const t = performance.now() / 1000 - start
        mesh.position.addScaledVector(dir, speed * (1/60))
        mesh.position.y += -9.8 * (1/60) * t
        mesh.scale.setScalar(Math.max(0, 1 - t / life))
        if (t > life) this.scene.remove(mesh)
      }
      ;(mesh as any).updateParticle = update
    }
  }

  private spawnWave() {
    const count = 4 + Math.floor(this.wave * 1.5)
    for (let i = 0; i < count; i++) {
      this.spawnEnemy()
    }
    this.updateHUD()
  }

  private spawnEnemy() {
    const id = this.nextId++
    const body = new Body({ mass: 1, shape: new Box(new Vec3(0.4, 0.8, 0.3)), position: new Vec3((Math.random()-0.5)*80, 1, (Math.random()-0.5)*80) })
    body.linearDamping = 0.2
    this.world.addBody(body)

    const root = new THREE.Group()
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, 0.6), new THREE.MeshStandardMaterial({ color: 0x9b59b6 }))
    torso.castShadow = true
    root.add(torso)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 16), new THREE.MeshStandardMaterial({ color: 0xfad390 }))
    head.position.y = 0.9
    head.castShadow = true
    root.add(head)
    this.scene.add(root)

    const enemy: EnemyEntity = { id, root, body, head, health: 100 + this.wave * 10, isAlive: true }
    this.enemies.push(enemy)
  }

  private updateHUD() {
    const spec = WEAPONS[this.weaponId]
    this.hud.health.textContent = `HP: ${this.player.health}`
    this.hud.ammo.textContent = `Ammo: ${this.ammoInMag[this.weaponId]}/${this.ammoReserve[this.weaponId]}`
    this.hud.weapon.textContent = spec.name + (this.isReloading ? ' (Reloading...)' : '')
    this.hud.wave.textContent = `Wave: ${this.wave}`
    this.hud.score.textContent = `Score: ${this.score}`
    this.hud.combo.textContent = `Combo x${this.combo}`
    this.hud.hiscore.textContent = `Hi-Score: ${this.hiscore}`
  }

  private animate = () => {
    requestAnimationFrame(this.animate)
    const dt = Math.min(0.05, this.clock.getDelta())
    this.accumulator += dt
    while (this.accumulator >= this.fixedDt) {
      this.stepPhysics(this.fixedDt)
      this.accumulator -= this.fixedDt
    }
    this.update(dt)
    this.render()
  }

  private stepPhysics(dt: number) {
    this.world.step(dt)
    for (const b of this.bullets) {
      b.mesh.position.set(b.body.position.x, b.body.position.y, b.body.position.z)
      b.life -= dt
      if (b.life <= 0) {
        this.world.removeBody(b.body)
        this.scene.remove(b.mesh)
      }
    }
    this.bullets = this.bullets.filter(b => b.life > 0)
  }

  private update(dt: number) {
    // Move player (simple, no world collision except ground)
    const forward = new THREE.Vector3()
    this.camera.getWorldDirection(forward)
    forward.y = 0; forward.normalize()
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0,1,0)).normalize()
    const wish = new THREE.Vector3()
      .addScaledVector(forward, this.input.fwd)
      .addScaledVector(right, this.input.strafe)
      .normalize()
      .multiplyScalar(this.player.speed * dt)
    this.player.position.add(wish)

    // gravity & ground
    if (!this.player.onGround) {
      this.player.velocity.y -= 9.82 * dt
      this.player.position.y += this.player.velocity.y * dt
      if (this.player.position.y <= 1.6) { this.player.position.y = 1.6; this.player.velocity.y = 0; this.player.onGround = true }
    }
    this.camera.position.copy(this.player.position)

    // Enemy AI: seek player
    for (const e of this.enemies) {
      if (!e.isAlive) continue
      const toPlayer = new THREE.Vector3().subVectors(this.player.position, new THREE.Vector3(e.body.position.x, e.body.position.y, e.body.position.z))
      toPlayer.y = 0
      const dist = toPlayer.length()
      toPlayer.normalize()
      const speed = 1.2 + this.wave * 0.15
      e.body.velocity.x = toPlayer.x * speed
      e.body.velocity.z = toPlayer.z * speed
      e.root.position.set(e.body.position.x, e.body.position.y, e.body.position.z)
      e.root.lookAt(this.player.position.x, e.root.position.y, this.player.position.z)
      if (dist < 1.1) {
        this.player.health = Math.max(0, this.player.health - (15 * dt))
        if (this.player.health <= 0) this.gameOver()
      }
    }

    // Pickups
    for (const p of this.pickups) {
      p.mesh.rotation.y += dt
      if (p.mesh.position.distanceTo(this.player.position) < 1.2) {
        if (p.type === 'health') this.player.health = Math.min(100, this.player.health + p.amount)
        if (p.type === 'ammo') this.ammoReserve[this.weaponId] += p.amount
        this.scene.remove(p.mesh)
        this.pickups = this.pickups.filter(x => x !== p)
        this.updateHUD()
      }
    }

    // Shooting
    if (this.input.shoot) this.tryShoot(dt)

    // Update HUD each frame minimally
    if (Math.random() < 0.2) this.updateHUD()
  }

  private gameOver() {
    this.combo = 1
    this.hud.startBtn.textContent = 'リスタート'
    this.hud.startBtn.style.display = ''
    this.hud.lockHint.style.display = ''
    this.controls.unlock()
    // Reset simple state
    this.player.health = 100
    this.score = 0
    this.wave = 1
    for (const e of this.enemies) { this.scene.remove(e.root); this.world.removeBody(e.body) }
    this.enemies = []
    this.pickups.forEach(p => this.scene.remove(p.mesh))
    this.pickups = []
    this.spawnWave()
    this.updateHUD()
  }

  private render() {
    // Main render
    this.renderer.setScissorTest(false)
    this.renderer.setViewport(0, 0, window.innerWidth, window.innerHeight)
    this.renderer.render(this.scene, this.camera)

    // Minimap render in scissor rect to the HUD minimap element
    const rect = this.hud.minimap.getBoundingClientRect()
    this.renderer.setScissorTest(true)
    const x = Math.floor(rect.left)
    const y = Math.floor(window.innerHeight - rect.bottom)
    const w = Math.floor(rect.width)
    const h = Math.floor(rect.height)
    this.renderer.setViewport(x, y, w, h)
    this.renderer.setScissor(x, y, w, h)
    this.miniCamera.position.set(this.player.position.x, 60, this.player.position.z)
    this.miniCamera.lookAt(this.player.position.x, 0, this.player.position.z)
    this.renderer.render(this.scene, this.miniCamera)

    // Update simple particles
    this.scene.traverse(obj => {
      const fn = (obj as any).updateParticle as (() => void) | undefined
      if (fn) fn()
    })
  }
}

