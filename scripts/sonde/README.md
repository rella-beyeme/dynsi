# Sondes de découverte DynMapSI

Les sondes sont à cadrer avec l'équipe infrastructure (Lionel). Chaque serveur ou VM envoie une fois par jour ce qu'il voit :

- son nom, son IP et son système ;
- sa capacité : cœurs, mémoire, disque ;
- les logiciels installés ;
- les ports en écoute ;
- les connexions établies.

Tout arrive dans **Découverte**, à qualifier. Les sondes ne modifient rien sur les serveurs et rien n'entre seul dans le référentiel.

## 1. Activer les sondes sur le serveur DynMapSI

```bash
cd /opt/dynsi
echo "PROBE_TOKEN=$(openssl rand -hex 32)" >> .env
grep PROBE_TOKEN .env            # notez la valeur pour les serveurs
./scripts/update.sh
```

## 2. Windows Server (tâche planifiée quotidienne)

Copier `sonde-windows.ps1` dans `C:\DynMapSI\`. Puis, dans un PowerShell administrateur :

```powershell
# Essai sans rien envoyer
C:\DynMapSI\sonde-windows.ps1 -Url https://dynmapsi.dyneff.fr -Token <jeton> -DryRun
# Envoi (ajouter -Insecure tant que le certificat interne n'est pas approuvé)
C:\DynMapSI\sonde-windows.ps1 -Url https://dynmapsi.dyneff.fr -Token <jeton>
# Tous les jours à 6 h, sous le compte SYSTEM
$a = New-ScheduledTaskAction -Execute "powershell.exe" -Argument '-NoProfile -ExecutionPolicy Bypass -File C:\DynMapSI\sonde-windows.ps1 -Url https://dynmapsi.dyneff.fr -Token <jeton>'
Register-ScheduledTask -TaskName "DynMapSI sonde" -Action $a -Trigger (New-ScheduledTaskTrigger -Daily -At 6am) -User SYSTEM -RunLevel Highest
```

Pour déployer sur plusieurs serveurs, passer par une GPO ou par l'outil de déploiement habituel.

## 3. Linux (cron quotidien)

```bash
sudo install -m 750 sonde-linux.sh /usr/local/sbin/dynmapsi-sonde
sudo DRY_RUN=1 /usr/local/sbin/dynmapsi-sonde https://dynmapsi.dyneff.fr <jeton> | head -c 600   # essai
echo '15 6 * * * root /usr/local/sbin/dynmapsi-sonde https://dynmapsi.dyneff.fr <jeton> >/dev/null 2>&1' | sudo tee /etc/cron.d/dynmapsi-sonde
```

Tant que le certificat interne n'est pas approuvé, ajouter `INSECURE=1` devant la commande.

## Ce que fait DynMapSI des données remontées

Les données arrivent dans **Découverte**, source « Sondes installées sur les serveurs ».

- **Machine non connue du référentiel :** elle est signalée « orpheline ».
- **Machine ajoutée au référentiel depuis la Découverte :** sa capacité est recopiée automatiquement. Pour un serveur physique, ce sont les cœurs, la mémoire et le stockage. Pour une VM, ce sont les ressources allouées. La page **Capacité des serveurs** se remplit ainsi.
- **Logiciels inconnus :** ils sont signalés « hors catalogue ».
- **Connexions :** elles apparaissent comme des flux à qualifier.

Le jeton se change en modifiant `PROBE_TOKEN`, puis en lançant `./scripts/update.sh`. Les anciennes sondes sont alors refusées.
