namespace GP.Core.Domain
{
    /// <summary>
    /// Where a tool is kept, in metres from the printed AR marker at the storage area
    /// entrance (x right, y up, z forward, same as Unity). The AR arrows point here.
    /// </summary>
    public sealed class StorageLocation
    {
        public StorageLocation(string id, string name, string zone, float x, float y, float z)
        {
            Id = id;
            Name = name;
            Zone = zone;
            X = x;
            Y = y;
            Z = z;
        }

        public string Id { get; }
        public string Name { get; }
        public string Zone { get; }
        public float X { get; }
        public float Y { get; }
        public float Z { get; }
    }
}
