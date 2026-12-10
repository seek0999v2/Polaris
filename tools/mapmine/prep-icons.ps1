# Turns the textures exported by `mapmine tex` (tools/mapmine/icons-raw) into the 64x64 marker icons in data/map/icons.
#   powershell -File tools/mapmine/prep-icons.ps1
Add-Type -AssemblyName System.Drawing
$raw = "tools/mapmine/icons-raw"; $out = "data/map/icons"; New-Item -ItemType Directory -Force $out | Out-Null
# key = source file (relative to icons-raw) [, crop as fractions x,y,w,h]
$icons = [ordered]@{
  chest = 'T-T-Icon-BR-SM-Athena-Chest-01'; rare_chest = 'T-T-Icon-BR-RareChestMarkII'; infinite_chest = 'T_UI_Icon_MiniMap_BrightCalm_Chest'
  vault = 'T_UI_Icon_MiniMap_BrightCalm_Vaults'; vault_chest = 'T_UI_ChampionVault_VaultIcon'; vending = 'T_UI_VendingMachine'; slurp_barrel = 'T-T-Icon-BR-SlurpBarrelItem'; slurp_tank = 'extra/T_UI_IconLibrary_droplet_128'; slurp_pipe = 'extra/T_UI_IconLibrary_Tap_128'; slurp_pool = 'extra/T_UI_IconLibrary_Waves_128'; tower = 'T_UI_Icon_MiniMap_BrightCalm_Tower'; cannon = 'T_UI_IconLibrary_Cannon_128'
  ammo = 'T-T-Icon-BR-AmmoBoxMarkIII'; extraction = 'T_UI_Extraction_Available'; shield = 'extra/T_UI_IconLibrary_shield_128'
  llama = 'T-T-Icon-BR-SM-Athena-SupplyLlama-01'; sprite_chest = 'extra/T_Questgiver_RelicChest_L'; warmup = 'T_UI_IconLibrary_Chest_128'
  launchpad = 'T-Icon_Trap_Athena_Launchpad'; zipline = 'T_UI_IconLibrary_ZipLine_128'; ascender = 'T-T-Icon-BR-Ascender'; rift = 'T-Icon-BR-Rift-Globe'
  sports_car = 'T-T-Icon-BR-SportsCar'; suv = 'T-Vehicles-SUV'; reboot = 'T_Icon_BR_Vehicle_RebootVanInteractable'
  service = 'T_UI_IconLibrary_Wrench_128'; gas = 'T_UI_IconLibrary_gaspump_128'
  campfire = 'T-Icon-BR-SM-Athena-Campfire'; produce = 'T-T-Icon-BR-ProduceBoxMkII'; slurp_truck = 'T-T-Icon-BR-SilkyTanker'
  mushroom = 'T-T-Icon-BR-Mushroom2'; ice = 'T-T-Icon-BR-IceMachine'; rod = 'T-T-Icon-BR-FishingRodTT'; fishing = 'T_UI_IconLibrary_fish_128'
  potty = 'T-T-Icon-BR-PortaPottyHiding'; dumpster = 'T_UI_Icon_LootingQuesting_DumpsterDiving_128'; bush = 'T-T-Icon-BR-SM-Athena-Bush-01'
  npc_boss = 'T_UI_Icon_Boss'; npc_hire = 'T_UI_NPC_Hire'; npc = 'T_UI_MiniMap_NPC'
  aria = 'npc/T_Soldier_MarkedBullet_FocusCoin'; asher = 'npc/T_Soldier_HardReset_FadeBite_L'; rosie = 'npc/T_Soldier_SproutKeep_Farm_Casual'
  drake = 'npc/T-AthenaSoldiers-Character-MallardVantage|0.36,0.02,0.28,0.28'; thor = 'npc/T_Soldier_TinkerHale_Swap_L'; vexx = 'npc/T_Soldier_ManicCarnival_RingBite_L'
  joey = 'npc/T-AthenaSoldiers-CarolinaChili_NPCLibrary|0.36,0.01,0.28,0.28'; brite = 'npc/T_Soldier_ChromaBlast_CarveBite_L'; peely = 'npc/T_Soldier_SplitSundae_CherryBite_L'
}
$S = 64
foreach ($k in $icons.Keys) {
  $spec = $icons[$k].Split('|'); $src = Join-Path $raw ($spec[0] + '.png')
  if (-not (Test-Path $src)) { Write-Warning "missing $src"; continue }
  $img = [System.Drawing.Image]::FromFile($src)
  $rect = New-Object System.Drawing.Rectangle 0, 0, $img.Width, $img.Height
  if ($spec.Count -gt 1) { $f = $spec[1].Split(',') | ForEach-Object { [double]$_ }; $rect = New-Object System.Drawing.Rectangle ([int]($f[0]*$img.Width)), ([int]($f[1]*$img.Height)), ([int]($f[2]*$img.Width)), ([int]($f[3]*$img.Height)) }
  $bmp = New-Object System.Drawing.Bitmap $S, $S, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp); $g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'; $g.PixelOffsetMode = 'HighQuality'; $g.CompositingQuality = 'HighQuality'
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, $S, $S), $rect, [System.Drawing.GraphicsUnit]::Pixel)
  $bmp.Save((Join-Path $out ($k + '.png')), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose(); $img.Dispose()
}
"$((Get-ChildItem $out -Filter *.png).Count) icons in $out"
