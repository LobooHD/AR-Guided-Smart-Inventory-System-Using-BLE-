// The look of the AR guidance: a glassy arrow that reads clearly over any camera image (the views
// set its colour, the theme's lime).
// No scene lights needed: a soft key light, a specular glint and an edge glow are worked out here,
// relative to the camera, so the arrow looks the same in a dark storeroom and in the Editor.
// A band of light runs from the arrow's tail to its tip to show which way to go.
Shader "GP/Guidance"
{
    Properties
    {
        _Color ("Colour", Color) = (0, 0.898, 1, 1)
        _Opacity ("Opacity", Range(0, 1)) = 0.92
        _RimStrength ("Edge glow", Range(0, 2)) = 0.9
        _FlowStrength ("Running light", Range(0, 1)) = 0.35
        _FlowSpeed ("Running light speed", Float) = 0.8
        _FlowRange ("Running light start and end (object Z)", Vector) = (-0.13, 0.13, 0, 0)
    }

    SubShader
    {
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" "IgnoreProjector" = "True" }

        Pass
        {
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite On
            Cull Back

            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"

            fixed4 _Color;
            half _Opacity;
            half _RimStrength;
            half _FlowStrength;
            half _FlowSpeed;
            float4 _FlowRange;

            struct appdata
            {
                float4 vertex : POSITION;
                float3 normal : NORMAL;
            };

            struct v2f
            {
                float4 pos : SV_POSITION;
                float3 viewNormal : TEXCOORD0;
                float3 viewDir : TEXCOORD1;
                float along : TEXCOORD2;
            };

            v2f vert (appdata v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.viewNormal = normalize(mul((float3x3)UNITY_MATRIX_IT_MV, v.normal));
                o.viewDir = normalize(-UnityObjectToViewPos(v.vertex));
                o.along = saturate((v.vertex.z - _FlowRange.x) / max(_FlowRange.y - _FlowRange.x, 0.0001));
                return o;
            }

            fixed4 frag (v2f i) : SV_Target
            {
                float3 n = normalize(i.viewNormal);
                float3 v = normalize(i.viewDir);

                // Key light from above and a little to the left of the viewer (view space).
                float3 l = normalize(float3(-0.35, 0.85, 0.4));
                float diffuse = saturate(dot(n, l));
                float spec = pow(saturate(dot(n, normalize(l + v))), 40.0) * 0.55;
                float rim = pow(1.0 - saturate(dot(n, v)), 2.5) * _RimStrength;

                float head = frac(_Time.y * _FlowSpeed);
                float flow = saturate(1.0 - abs(i.along - head) * 6.0) * _FlowStrength;

                float3 colour = _Color.rgb * (0.30 + 0.80 * diffuse)
                    + (_Color.rgb * 0.6 + 0.4) * (rim + flow)
                    + spec;
                return fixed4(colour, _Opacity * _Color.a);
            }
            ENDCG
        }
    }

    Fallback "Unlit/Color"
}
