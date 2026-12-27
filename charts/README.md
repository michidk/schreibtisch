# Schreibtisch Helm chart

Runs one Schreibtisch container and a Hodor authentication sidecar. The Service
routes exclusively through Hodor; Schreibtisch listens on Pod loopback. SQLite,
images, document history, and configured AI provider credentials live on one
persistent volume. The Deployment uses `Recreate` so upgrades never run two
writers against SQLite.

Create an authentication Secret in the target namespace, using your own values:

```sh
kubectl create secret generic schreibtisch-auth \
  --from-literal=password='your-login-password' \
  --from-literal=secret='a-long-random-session-signing-key' \
  --from-literal=upstream-token='a-different-long-random-token'

helm upgrade --install schreibtisch oci://ghcr.io/michidk/charts/schreibtisch \
  --version 0.1.1 \
  --set existingSecret=schreibtisch-auth \
  --set image.tag=sha-<commit>
```

Container images are published to `ghcr.io/michidk/schreibtisch` for AMD64 and
ARM64. Main publishes `main`, `latest`, and `sha-<short commit>` tags; version tags
publish their matching semver tags. Prefer an immutable `image.digest` for a
running deployment. Version tags must match `charts/Chart.yaml`; after the image
passes its checks and is published, CI publishes the packaged chart to
`oci://ghcr.io/michidk/charts/schreibtisch`. CI also retains the package as its
`helm-chart` artifact. The chart's default image tag matches its application
release; production should override it with an immutable digest.

For lohrit-prod, the sibling `k8s` repository owns the chart version, image digest,
storage, Secret references, and ingress. Release changes there and let its
Gatekeeper-approved deployment workflow apply them; do not install this chart
manually into the production cluster.

For access through an ingress controller:

```yaml
existingSecret: schreibtisch-auth
image:
  digest: sha256:your-image-digest
ingress:
  enabled: true
  className: nginx
  host: writing.example.com
  tls:
    - secretName: writing-tls
      hosts: [writing.example.com]
hodor:
  trustProxy: true
  trustedProxyCidrs: [10.42.0.0/16] # Replace with your ingress proxy's CIDRs.
```

The proxy must support WebSockets for `/collaboration` and streaming responses.
Set Hodor's trusted proxy ranges to the actual ingress source networks. TLS
configuration enables secure session cookies automatically. For local access,
forward the Service port to localhost; it still requires Hodor login.

The default PVC requests 5 GiB and is retained on Helm uninstall. Back up the
whole volume, including `provider-secrets/`, before upgrades. Existing storage can
be selected with `persistence.existingClaim`. Set `persistence.storageClass` when
your cluster has no default StorageClass. `persistence.enabled=false` uses an
empty directory for disposable tests and loses all data when the Pod is replaced.

Configure AI providers in the application's global settings after signing in.
API keys do not belong in Helm values or the container image. Migrations run
when the application starts; no separate migration job is needed for this
single-instance SQLite deployment.
